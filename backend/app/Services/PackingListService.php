<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class PackingListService
{
    public function __construct(private PublicListService $publicLists, private PublicReactionService $reactions, private UngroupedPlacementService $placements) {}

    /**
     * API-17 公開リストを自分用にコピーする。D-136：元のリストの今の内容ではなく、公開用の写しを写す。
     * コピー元には公開内容の番号を記録する。よくコピーされている順（D-117）とコピーした人の数は、
     * コピーを消しても減らない別の記録で数える（D-203）。
     */
    public function copyPublic(User $user, PublicList $source): PackingList
    {
        return DB::transaction(function () use ($user, $source) {
            // C-05・D-50：通常の新規作成と同じ本人のロックで、同時操作でも100件に収める
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            // 公開内容の削除と直列にし、消えた内容はコピーしない
            $original = PublicList::listed()->whereKey($source->id)->lockForUpdate()->first() ?? abort(404);
            $copy = $this->copyLocked($user, $original, $original->title, null);
            // D-203：上限などでコピーできなかったときは記録しない
            $this->reactions->recordCopyLocked($user, $original);

            return $copy;
        });
    }

    /**
     * API-49 限定公開のリンクのリストを自分用にコピーする（D-114）。条件と写し方は公開リストのコピー（API-17）と同じ。
     */
    public function copyShared(User $user, string $token): PackingList
    {
        return DB::transaction(function () use ($user, $token) {
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            // ロックした後で確かめ、止めたリンク・運営が非公開にしたリストはコピーしない（D-43・D-48）
            $original = PackingList::where('share_token', $token)->lockForUpdate()->first();
            abort_unless($original !== null && $original->moderated_at === null, 404);

            return $this->copyLocked($user, $original, $original->title, $original->id);
        });
    }

    /**
     * API-50 自分のリストを、入力した名前の新しいリストに複製する（D-116）。写し方は公開リストのコピー（API-17）と同じ。
     */
    public function duplicate(User $user, PackingList $list, string $title): PackingList
    {
        return DB::transaction(function () use ($user, $list, $title) {
            // C-05・D-50：コピーと同じく本人→リストの順にロックし、同時に押しても100件に収める
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $original = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            // D-48・D-116：複製で運営の非公開をすり抜けて公開できないよう、運営が非公開にしたリストは写さない
            if ($original->moderated_at !== null) {
                throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
            }

            // D-116：よくコピーされている順（D-117）は他人のコピーだけを数えるので、本人の複製は元を記録しない
            return $this->copyLocked($user, $original, $title, null, true);
        });
    }

    /**
     * API-46 限定公開のリンクを作る（D-114）。すでにあれば同じリンクを返し、作り直さない。
     */
    public function createShareLink(PackingList $list): string
    {
        return DB::transaction(function () use ($list) {
            // 同時に押されても、片方の応答のリンクが使えなくならないよう、1つのリンクにそろえる
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            if ($locked->moderated_at !== null) {
                throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
            }

            if ($locked->share_token === null) {
                // D-119：共同編集中のリストは非公開だけ。メンバーが足した持ち物を、知らないうちにほかの人へ見せない
                if ($locked->isCollaborative()) {
                    throw new ApiException(ApiErrorCode::ListCollaborative, '共同編集中のリストは、リンクで共有できません。');
                }
                $locked->share_token = Str::random(PackingList::SHARE_TOKEN_LENGTH);
                // D-114：リンクはリストの内容ではないので、自分のリスト一覧の順番（updated_at、D-24）を変えない
                $locked->timestamps = false;
                $locked->save();
            }

            return $locked->share_token;
        });
    }

    /**
     * API-47 限定公開のリンクを止める（D-114）。リンクがなくても成功にする。
     */
    public function stopShareLink(PackingList $list): void
    {
        $list->share_token = null;
        // D-114：作るときと同じく、自分のリスト一覧の順番を変えない
        $list->timestamps = false;
        $list->save();
    }

    /**
     * ロックした元のリスト（API-49・API-50）か公開用の写し（API-17、D-136）を、本人の非公開・未チェックのリストとして写す。
     * どちらも名前・説明文・カテゴリー・グループ・持ち物を同じ項目名で持つ。
     * D-250：限定公開のリンクからのコピー（API-49）は、リンクに出していない非表示の項目・グループを写さない。
     * 自分の複製（API-50、$ownDuplicate）は非表示のものも写し、非表示のまま始める（利用者が選んだ）。
     * D-286：「くり返し使うリスト」の設定は、自分の複製だけが選んだ値のまま（null も）引き継ぐ。公開リスト・リンクからのコピーは
     * 選んでいない状態（カテゴリーの初期設定）で始める（公開した人の使い方を写さない）。
     */
    private function copyLocked(User $user, PackingList|PublicList $original, string $title, ?int $sourceListId, bool $ownDuplicate = false): PackingList
    {
        if ($user->packingLists()->count() >= PackingList::MAX_PER_USER) {
            throw new ApiException(ApiErrorCode::ListLimitReached, 'リストは100件までです。');
        }

        // D-61：親をロックしてから読むことで、分類の保存途中をコピーしない
        $visible = function ($query) use ($original, $ownDuplicate) {
            if ($original instanceof PackingList && ! $ownDuplicate) {
                $query->shown();
            }
            $query->orderBy('sort_order')->orderBy('id');
        };
        $original->load(['groups' => $visible, 'items' => $visible]);
        if ($original instanceof PackingList && ! $ownDuplicate) {
            $this->placements->withoutHiddenGroups($original, $original->items);
        }
        // D-97：コピー先も安全上限を超えないようにする。コピーは1時間の件数には数えない
        if ($original->items->count() > PackingListItem::MAX_PER_LIST) {
            throw new ApiException(ApiErrorCode::ItemLimitReached, '1つのリストに入れられる項目は2,000件までです。');
        }
        $copy = $user->packingLists()->make([
            'title' => $title,
            'description' => $original->description,
            'category_id' => $original->category_id,
            'is_recurring' => $ownDuplicate ? $original->is_recurring : null,
        ]);
        $copy->source_list_id = $sourceListId;
        $copy->source_public_list_id = $original instanceof PublicList ? $original->id : null;
        $copy->save();

        $groupIds = [];
        foreach ($original->groups as $group) {
            // D-122：チェックの動きは写す。前回チェックした日は写さない（持ち物は未チェックで始める）
            $groupIds[$group->id] = $copy->groups()->create([
                'name' => $group->name,
                'sort_order' => $group->sort_order,
                'check_mode' => $group->check_mode,
                // D-250：自分の複製では非表示のまま写す（公開リスト・リンクからのコピーには非表示のものがない）
                'is_hidden' => $original instanceof PackingList && $group->is_hidden,
            ])->id;
        }

        foreach ($original->items as $item) {
            $newItem = $copy->items()->make([
                'name' => $item->name,
                // D-141：メモも写す（公開リストからのコピーは、公開した時点のメモ）
                'memo' => $item->memo,
                'sort_order' => $item->sort_order,
                'is_checked' => false,
                'is_hidden' => $original instanceof PackingList && $item->is_hidden,
            ]);
            // D-223：写した本人を、最後に追加・変えた人にする（元の項目の人は写さない）
            $newItem->edited_by = $user->id;
            $newItem->group_id = $item->group_id === null ? null : $groupIds[$item->group_id];
            // D-295：グループの間・上に置いた未分類の項目は、写した先でも同じ場所に置く
            $newItem->above_group_id = $item->above_group_id === null ? null : $groupIds[$item->above_group_id];
            $newItem->save();
        }

        // API-17：非公開・moderated_at=null・revision=0は新規作成時の既定値を使う
        return $copy->refresh();
    }

    public function moderate(PackingList $list, bool $release): void
    {
        DB::transaction(function () use ($list, $release) {
            // D-48：本人の公開操作と同じロックで、運営による非公開を優先する（D-260：削除して整理を待っているリストも）
            $locked = PackingList::withTrashed()->whereKey($list->id)->lockForUpdate()->firstOrFail();
            $locked->moderated_at = $release ? null : now();
            $locked->save();
            // D-136：公開用の写しも消す。解除後の公開は本人が確認して切り替える（D-42・48）
            if (! $release) {
                $this->publicLists->removeLocked($locked);
            }
        });
    }

    /**
     * API-92 削除したリストを戻す（D-260）。次の日の0時の整理で完全に消すまでだけ戻せる。
     * 作成・複製と同じく本人 → リストの順にロックして、100件に収める（削除した後に作っていれば戻せない）。
     * すでに戻っていれば何も変えずに成功にする（送り直しても同じ）。整理で消えた後は404。
     */
    public function restore(User $user, PackingList $list): void
    {
        DB::transaction(function () use ($user, $list) {
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $locked = PackingList::withTrashed()->whereKey($list->id)->lockForUpdate()->first() ?? abort(404);
            if (! $locked->trashed()) {
                return;
            }

            if ($user->packingLists()->count() >= PackingList::MAX_PER_USER) {
                throw new ApiException(ApiErrorCode::ListLimitReached, 'リストは100件までです。');
            }

            // D-24：削除したときと同じく更新日時を変えず、一覧の元の位置に戻す
            $locked->timestamps = false;
            $locked->restore();
        });
    }

    /**
     * API-06 リストの作成。D-16：最初は非公開（公開用の写しを作らない、D-136）。
     *
     * @param  array{title: string, category_id: int, description?: string|null, is_recurring?: bool}  $attributes
     */
    public function create(User $user, array $attributes): PackingList
    {
        return DB::transaction(function () use ($user, $attributes) {
            // C-05：99件の人が同時に2件送っても101件にならないよう、本人の行をロックしてから数える
            User::whereKey($user->id)->lockForUpdate()->first();

            if ($user->packingLists()->count() >= PackingList::MAX_PER_USER) {
                throw new ApiException(ApiErrorCode::ListLimitReached, 'リストは100件までです。');
            }

            // grouping_revision などのDBの既定値を、応答にもそのまま返すため読み直す
            return $user->packingLists()->create($attributes)->refresh();
        });
    }
}
