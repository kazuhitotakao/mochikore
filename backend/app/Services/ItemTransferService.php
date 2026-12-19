<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\PublicListItem;
use App\Models\User;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * 選んだ持ち物を、自分の別のリストへコピー・移動する（F-32）。公開リスト・限定公開のリストから自分のリストへ取り込む（F-33）。
 * 移し先では元の並び順のまま末尾に入れ、指定したグループ（なければ未分類）にまとめる。グループそのものは写さない（D-118）。
 */
class ItemTransferService
{
    private const COPY = 'copy';

    private const MOVE = 'move';

    private const IMPORT = 'import';

    public function __construct(
        private ItemAdditionLimiter $additionLimiter,
        private PrivateGroupService $privateGroups,
    ) {}

    /**
     * API-51 コピー。元の持ち物は残し、移し先には未チェックで入れる。
     *
     * @param  list<int>  $itemIds
     * @return array{list: PackingList, count: int, is_public: bool}
     */
    public function copy(User $user, PackingList $source, array $itemIds, ?int $destinationListId, ?string $newListTitle, ?int $groupId): array
    {
        // D-97・D-118：持ち物が増えるので、まとめて追加と同じく件数で1時間の回数に数える
        return $this->additionLimiter->attempt(
            $user->id,
            count($itemIds),
            fn () => $this->transfer($user, $source, $itemIds, $destinationListId, $newListTitle, $groupId, self::COPY, $this->ensureNotModerated(...)),
        );
    }

    /**
     * API-52 移動。同じ持ち物（同じID）を移し先へ移し、チェックは保つ。全体の数は増えないので回数には数えない（D-97）。
     *
     * @param  list<int>  $itemIds
     * @return array{list: PackingList, count: int, is_public: bool}
     */
    public function move(User $user, PackingList $source, array $itemIds, ?int $destinationListId, ?string $newListTitle, ?int $groupId): array
    {
        return $this->transfer($user, $source, $itemIds, $destinationListId, $newListTitle, $groupId, self::MOVE, $this->ensureNotModerated(...));
    }

    /**
     * API-53 公開リストから取り込む。写し方はコピーと同じで、元のリストは変えない（D-118）。
     * D-136：元のリストの今の内容ではなく、公開用の写しの持ち物を取り込む。item_ids は写しの持ち物の番号。
     *
     * @param  list<int>  $itemIds
     * @return array{list: PackingList, count: int, is_public: bool}
     */
    public function importFromPublic(User $user, PublicList $public, array $itemIds, ?int $destinationListId, ?string $newListTitle, ?int $groupId): array
    {
        return $this->additionLimiter->attempt(
            $user->id,
            count($itemIds),
            fn () => $this->transfer($user, $public, $itemIds, $destinationListId, $newListTitle, $groupId, self::IMPORT,
                null),
        );
    }

    /**
     * API-54 限定公開のリンクのリストから取り込む（D-114・D-118）。
     *
     * @param  list<int>  $itemIds
     * @return array{list: PackingList, count: int, is_public: bool}
     */
    public function importFromShared(User $user, string $token, array $itemIds, ?int $destinationListId, ?string $newListTitle, ?int $groupId): array
    {
        // 止めたリンクで回数を数えないよう、先にリストを見つける。ロックした後にもう一度確かめる
        $source = PackingList::where('share_token', $token)->whereNull('moderated_at')->first() ?? abort(404);

        return $this->additionLimiter->attempt(
            $user->id,
            count($itemIds),
            fn () => $this->transfer($user, $source, $itemIds, $destinationListId, $newListTitle, $groupId, self::IMPORT,
                fn (PackingList $from) => abort_unless($from->share_token === $token && $from->moderated_at === null, 404)),
        );
    }

    /**
     * D-116・D-118：複製と同じく、運営が非公開にしたリストの持ち物は写させない（非公開をすり抜けないため）。
     */
    private function ensureNotModerated(PackingList $from): void
    {
        if ($from->moderated_at !== null) {
            throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
        }
    }

    /**
     * @param  PackingList|PublicList  $source  元のリスト。公開リストからの取り込みは公開用の写し（D-136）
     * @param  list<int>  $itemIds
     * @param  (Closure(PackingList|PublicList): void)|null  $ensureSource  ロックした元を、操作ごとの条件で確かめる
     * @return array{list: PackingList, count: int, is_public: bool}
     */
    private function transfer(User $user, PackingList|PublicList $source, array $itemIds, ?int $destinationListId, ?string $newListTitle, ?int $groupId, string $mode, ?Closure $ensureSource): array
    {
        return DB::transaction(function () use ($user, $source, $itemIds, $destinationListId, $newListTitle, $groupId, $mode, $ensureSource) {
            if ($destinationListId === null) {
                // C-05・D-50：新しいリストを作るので、作成・複製と同じく本人を先にロックして100件に収める
                User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            }
            // 2つのリストはIDの順にロックし、逆向きのコピー・移動が同時に来ても互いに待ち続けないようにする。
            // 公開内容は、移し先の後でロックし、削除と並行しても途中の状態を取り込まない（D-196）。
            $locked = PackingList::whereKey(array_filter([$source instanceof PackingList ? $source->id : null, $destinationListId]))
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $from = $source instanceof PublicList
                ? (PublicList::listed()->whereKey($source->id)->lockForUpdate()->first() ?? abort(404))
                : ($locked->get($source->id) ?? abort(404));
            $ensureSource?->__invoke($from);
            $sourceListId = $from instanceof PublicList ? $from->packing_list_id : $from->id;

            $to = null;
            if ($destinationListId !== null) {
                $to = $locked->get($destinationListId);
                // V-26・D-119：移し先は、元とは別の、自分が所有するか共同編集のメンバーであるリストだけ。
                // 他人のリストかどうかは知らせない
                if ($to === null || ! $to->isAccessibleBy($user) || $to->id === $sourceListId) {
                    $key = $mode === self::IMPORT ? 'validation.import_items.destination' : 'validation.transfer_items.destination';
                    throw ValidationException::withMessages(['destination_list_id' => [__($key)]]);
                }
            }

            // V-26：ロックした後で、元のリストの削除していない持ち物か確かめる。1件でも違えば全体を拒否する。
            // D-236：自分のリストからのコピー・移動では、ほかのメンバーの「自分だけ」のグループの項目を選べない。
            // 限定公開のリンクからの取り込みでは、「自分だけ」のグループの項目をどれも選べない（リンクに出していないため）
            $query = $from->items();
            if ($from instanceof PackingList) {
                // D-250：限定公開のリンクに出していない非表示の項目も選べない
                $mode === self::IMPORT ? $query->shared()->shown() : $query->visibleTo($user);
                $query->with('group');
            }
            $items = $query->whereKey($itemIds)->orderBy('sort_order')->orderBy('id')->get();
            if ($items->count() !== count($itemIds)) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.transfer_items.items')],
                ]);
            }
            // D-236：移し先のグループは、移し先でこの人に見えるもの（本人の「自分だけ」も選べる）
            $toGroup = $to === null || $groupId === null ? null : $to->groups()->visibleTo($user)->whereKey($groupId)->first();
            if ($groupId !== null && $toGroup === null) {
                throw ValidationException::withMessages([
                    'destination_group_id' => [__('validation.transfer_items.group')],
                ]);
            }

            if ($to === null) {
                if ($user->packingLists()->count() >= PackingList::MAX_PER_USER) {
                    throw new ApiException(ApiErrorCode::ListLimitReached, 'リストは100件までです。');
                }
                // D-118：カテゴリーは元のリストと同じ。非公開で作る（D-16）。後から SC-06 で変えられる。
                // 取り込みでもコピー元（source_list_id）は記録せず、よくコピーされている順（D-117）に数えない
                $to = $user->packingLists()->create([
                    'title' => $newListTitle,
                    'category_id' => $from->category_id,
                ]);
            }

            // D-97：移し先も安全上限を超えないようにする
            if ($to->items()->count() + $items->count() > PackingListItem::MAX_PER_LIST) {
                throw new ApiException(ApiErrorCode::ItemLimitReached, '1つのリストに入れられる項目は2,000件までです。');
            }

            // 元の並び順のまま、移し先の末尾（削除していない持ち物の最大値＋1から）に入れる
            $next = (int) $to->items()->max('sort_order') + 1;
            if ($mode === self::MOVE) {
                // 同じ行の所属を変える。IDは検証済みの整数なので、そのまま式に入れる
                $cases = $items->values()
                    ->map(fn (PackingListItem $item, int $index) => 'WHEN '.$item->id.' THEN '.($next + $index))
                    ->implode(' ');
                PackingListItem::whereKey($items->modelKeys())->update([
                    'packing_list_id' => $to->id,
                    'group_id' => $groupId,
                    'sort_order' => DB::raw("CASE id {$cases} END"),
                    // D-223：移し先のリストには、移した本人が足したことになるので、最後に追加・変えた人にする
                    'edited_by' => $user->id,
                ]);
            } else {
                // コピー・取り込みは新しい持ち物として、未チェックで入れる（元のチェックは写さない）
                $now = now();
                PackingListItem::insert($items->values()->map(fn (PackingListItem|PublicListItem $item, int $index) => [
                    'packing_list_id' => $to->id,
                    'group_id' => $groupId,
                    'name' => $item->name,
                    // D-141：メモも写す。移動は同じ行を動かすので、メモもそのまま
                    'memo' => $item->memo,
                    'sort_order' => $next + $index,
                    'is_checked' => false,
                    'is_repeating' => $item->is_repeating,
                    // D-223：写した本人を、最後に追加・変えた人にする（元の項目の人は写さない）
                    'edited_by' => $user->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ])->all());
            }

            if ($groupId !== null) {
                // D-106：空だったグループに持ち物が入ったら、空のときのチェックの記録を外す
                $to->groups()->whereKey($groupId)->update(['is_checked' => false]);
            }
            // D-24・D-59：持ち物が増えたので revision を増やし、一覧の上に戻す（increment は updated_at も変える）。
            // D-236：本人の「自分だけ」のグループへ入れたときは、本人の版だけを進める
            $this->privateGroups->recordChange($to, $user, $toGroup === null || ! $toGroup->isPrivate());

            if ($mode === self::MOVE) {
                // D-136：公開内容は写しなので、全部移して0件になっても自動で非公開にしない（D-51をやめた）。
                // D-236：本人の「自分だけ」のグループの項目だけを移したときは、元のリストも本人の版だけを進める
                $this->privateGroups->recordChange($from, $user, $items->contains(fn (PackingListItem $item) => ! $item->isPrivate()));
            }

            // is_public は元のリストの公開状態（コピー・移動の画面が使う）。公開リストからの取り込みでは使わない
            return ['list' => $to, 'count' => $items->count(), 'is_public' => $from instanceof PackingList && $from->is_public];
        });
    }
}
