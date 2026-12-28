<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PublicList;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * D-196：公開内容の作成と削除を、元のリストの編集から分ける。
 */
class PublicListService
{
    public function __construct(private TagService $tags, private UngroupedPlacementService $placements) {}

    /**
     * @param  list<string>  $tags  D-82：付けるタグ（任意、5個まで）。送り直しで今ある公開内容を返すときは変えない
     */
    public function publish(User $user, PackingList $list, bool $showDisplayName = false, array $tags = []): PublicList
    {
        return DB::transaction(function () use ($user, $list, $showDisplayName, $tags) {
            // 退会と順番をそろえ、処理の途中で公開内容が増えないようにする（D-196）。
            User::query()->lockForUpdate()->findOrFail($user->id);
            $locked = PackingList::query()->lockForUpdate()->findOrFail($list->id);
            abort_unless($locked->user_id === $user->id, 404);

            $current = $locked->publicList()->lockForUpdate()->first();
            if ($current !== null) {
                return $current;
            }

            $this->ensurePublishable($locked);

            // D-200：元のリストを消しても公開は残るので、作る→公開→元を消すの繰り返しで増え続けないよう本人の数で止める。
            // 本人を先にロックしているので、同時に公開しても上限を超えない（公開内容の更新 API-73 は数を増やさないので見ない）
            if (PublicList::query()->where('user_id', $user->id)->count() >= PublicList::MAX_PER_USER) {
                throw new ApiException(ApiErrorCode::PublicListLimitReached, '公開リストは100件までです。「自分の公開リスト」で削除してから公開してください。');
            }

            $public = $this->writeSnapshot($locked, now(), $showDisplayName);
            $this->tags->sync($public, $tags);

            return $public;
        }, 3);
    }

    /**
     * D-207：公開リスト一覧のカテゴリーの選択に出す、カテゴリーごとの公開リストの件数。一覧と同じく、見られるものだけを数える。
     * 検索の言葉とは合わせない（言葉を入れている間は画面が件数を出さない）。全体が少ないうちは null で、画面は件数を出さない。
     *
     * @return list<array{category_id: int, lists_count: int}>|null
     */
    public function categoryCounts(): ?array
    {
        $counts = PublicList::listed()
            ->selectRaw('category_id, COUNT(*) as lists_count')
            ->groupBy('category_id')
            ->orderBy('category_id')
            ->toBase()
            ->get();

        if ($counts->sum('lists_count') < PublicList::CATEGORY_COUNTS_FROM) {
            return null;
        }

        return $counts->map(fn (object $row) => [
            'category_id' => (int) $row->category_id,
            'lists_count' => (int) $row->lists_count,
        ])->all();
    }

    /**
     * D-208：公開リスト一覧の並び順を選んでいないときの並び。一覧と同じく、見られる公開リストだけを数える。
     * 検索・カテゴリーの条件とは合わせない（条件を変えるたびに、選んでいない並び順が入れ替わらないように）。
     */
    public function defaultSort(): string
    {
        $copied = PublicList::listed()->has('copies', '>=', PublicList::DEFAULT_MOST_COPIED_COPIES)->count();

        return $copied >= PublicList::DEFAULT_MOST_COPIED_LISTS ? PackingList::SORT_MOST_COPIED : PackingList::SORT_NEWEST;
    }

    public function refresh(User $user, PackingList $list): PublicList
    {
        return DB::transaction(function () use ($user, $list) {
            // 公開・削除・退会と同じ順番でロックし、削除済みの公開リストを復活させない。
            User::query()->lockForUpdate()->findOrFail($user->id);
            $locked = PackingList::query()->lockForUpdate()->findOrFail($list->id);
            abort_unless($locked->user_id === $user->id, 404);

            $current = $locked->publicList()->lockForUpdate()->first();
            abort_unless($current !== null && $current->user_id === $user->id, 404);
            $this->ensurePublishable($locked);

            // 公開URL・初回公開日・コピー元・通報を保つため、公開リストの行は残して内容だけ差し替える。
            $current->update($this->snapshotFields($locked));
            $current->items()->delete();
            $current->groups()->delete();
            $this->writeSnapshotContents($locked, $current);

            return $current;
        }, 3);
    }

    public function delete(User $user, PublicList $publicList): void
    {
        DB::transaction(function () use ($user, $publicList) {
            User::query()->lockForUpdate()->findOrFail($user->id);
            $locked = PublicList::query()->lockForUpdate()->findOrFail($publicList->id);
            abort_unless($locked->user_id === $user->id, 404);

            $locked->delete();
        }, 3);
    }

    public function updateDisplayName(User $user, PublicList $publicList, bool $showDisplayName): PublicList
    {
        return DB::transaction(function () use ($user, $publicList, $showDisplayName) {
            // D-32・D-196：退会・削除と同じ順にロックし、元のリストが消えても本人は表示名を外せるようにする。
            User::query()->lockForUpdate()->findOrFail($user->id);
            $locked = PublicList::listed()->lockForUpdate()->findOrFail($publicList->id);
            abort_unless($locked->user_id === $user->id, 404);
            $locked->update(['show_display_name' => $showDisplayName]);

            return $locked;
        }, 3);
    }

    /**
     * D-82：公開した後に、本人がタグを置き換える（API-96）。公開ID・公開日時・公開内容は変えない。
     * 表示名の切り替え（API-83）と同じく、元のリストを削除した後でも変えられる。
     *
     * @param  list<string>  $tags
     */
    public function updateTags(User $user, PublicList $publicList, array $tags): PublicList
    {
        return DB::transaction(function () use ($user, $publicList, $tags) {
            User::query()->lockForUpdate()->findOrFail($user->id);
            $locked = PublicList::listed()->lockForUpdate()->findOrFail($publicList->id);
            abort_unless($locked->user_id === $user->id, 404);
            $this->tags->sync($locked, $tags);

            return $locked;
        }, 3);
    }

    /**
     * D-197：通報メールの番号（公開ID）で、運営が公開を取り下げる。元のリストが残っていれば運営の非公開にして、
     * 本人が公開し直せないようにする（D-48）。元のリストを消した公開内容は、公開内容だけを取り下げる（D-196）。
     *
     * @return PublicList|null 取り下げた公開内容。見つからなければ null
     */
    public function moderate(int $publicListId): ?PublicList
    {
        return DB::transaction(function () use ($publicListId) {
            // 公開・公開内容の更新と同じく、元のリスト → 公開内容の順にロックする。
            // D-260：削除して整理を待っている元のリストも非公開にし、戻したときに公開し直せないようにする
            $listId = PublicList::whereKey($publicListId)->value('packing_list_id');
            $original = $listId === null ? null : PackingList::withTrashed()->whereKey($listId)->lockForUpdate()->first();
            $public = PublicList::whereKey($publicListId)->lockForUpdate()->first();
            if ($public === null) {
                return null;
            }

            if ($original !== null) {
                $original->moderated_at = now();
                $original->save();
            }
            $public->delete();

            return $public;
        }, 3);
    }

    /** D-48：運営が元のリストを非公開にしたときは、紐づいた公開内容も消す。 */
    public function removeLocked(PackingList $locked): void
    {
        $locked->publicList()->delete();
    }

    /**
     * 元のリストの今の内容を、公開用の写しとして保存する。チェック状態・前回チェックした日・チェックした人・
     * 空のグループのチェック・削除した持ち物は写さない（D-136）。グループと持ち物は API-07 と同じ並びで写す。
     * 元のリストはロックした後で呼ぶ（分類の保存の途中を写さない、D-61）。
     */
    public function writeSnapshot(PackingList $list, Carbon $publishedAt, bool $showDisplayName = false): PublicList
    {
        $public = $list->publicList()->create([
            ...$this->snapshotFields($list),
            'user_id' => $list->user_id,
            'published_at' => $publishedAt,
            'show_display_name' => $showDisplayName,
        ]);
        $this->writeSnapshotContents($list, $public);

        return $public;
    }

    /** @return array<string, mixed> */
    private function snapshotFields(PackingList $list): array
    {
        return [
            'title' => $list->title,
            'description' => $list->description,
            'category_id' => $list->category_id,
            'content_updated_at' => now(),
        ];
    }

    private function writeSnapshotContents(PackingList $list, PublicList $public): void
    {
        $groupIds = [];
        // D-250：非表示の項目・グループは入れない（利用者が選んだ：見えている分だけを公開する）
        foreach ($list->groups()->shown()->orderBy('sort_order')->orderBy('id')->get() as $group) {
            $groupIds[$group->id] = $public->groups()->create([
                'name' => $group->name,
                'sort_order' => $group->sort_order,
                'check_mode' => $group->check_mode,
            ])->id;
        }

        // 持ち物は最大2,000件（D-97）なので、まとめて入れる
        $items = $list->items()->shown()->orderBy('sort_order')->orderBy('id')->get(['name', 'memo', 'group_id', 'above_group_id', 'sort_order']);
        $this->placements->withoutHiddenGroups($list, $items);
        foreach ($items->chunk(500) as $chunk) {
            $public->items()->insert($chunk->map(fn ($item) => [
                'public_list_id' => $public->id,
                'group_id' => $item->group_id === null ? null : $groupIds[$item->group_id],
                'above_group_id' => $item->above_group_id === null ? null : $groupIds[$item->above_group_id],
                'name' => $item->name,
                // D-141：メモも写す。公開した後に元のメモを変えても、写しは変わらない
                'memo' => $item->memo,
                'sort_order' => $item->sort_order,
            ])->values()->all());
        }
    }

    /**
     * 公開の条件（D-48・D-196・D-119）。
     */
    private function ensurePublishable(PackingList $locked): void
    {
        if ($locked->moderated_at !== null) {
            throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
        }

        // D-250：写しに入らない非表示の項目は数えない
        if (! $locked->items()->shown()->exists()) {
            throw new ApiException(ApiErrorCode::ListHasNoItems, '公開するには項目が1件以上必要です。');
        }

        // D-119：共同編集中のリストは非公開だけ。招待と同時に押されても、同じ親のロックで片方を断る
        if ($locked->isCollaborative()) {
            throw new ApiException(ApiErrorCode::ListCollaborative, '共同編集中のリストは公開できません。');
        }
    }
}
