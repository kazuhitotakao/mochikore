<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Enums\GroupCheckMode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * API-30 グループ整理の保存（F-19、D-56〜D-61、06_API一覧「グループ整理のAPI仕様」）。
 * グループの作成・名前・順番・削除と、持ち物の所属（group_id）・全体の順番（D-180）を1回で置き換え、
 * グループ整理で足した項目（D-183）を作り、消した項目（D-186）を一時削除する。今ある持ち物の名前・チェックは書き換えない（D-60）。
 */
class GroupingService
{
    public function __construct(
        private ItemAdditionLimiter $additionLimiter,
        private PackingListItemService $itemService,
        private UngroupedPlacementService $placements,
    ) {}

    /**
     * @param  list<array{key: string, id: int|null, name: string, check_mode: string}>  $groups  配列の順が見出しの順
     * @param  list<array{item_id: int, group_key: string|null, above_group_key?: string|null}>  $assignments
     * @param  list<int|string>|null  $itemOrder  D-180：全有効持ち物の新しい順。null（省略）なら順番を変えない。
     *                                            D-183：新しい項目は new_items の key で入れる
     * @param  list<array{key: string, name: string, group_key: string|null, above_group_key?: string|null}>  $newItems  D-183：グループ整理で足した項目
     * @param  list<int>  $deletedItemIds  D-186：グループ整理で消した項目（assignments・itemOrder には入れない）
     * @return array<string, int> groups の key と、保存後のグループIDの対応（group_key_map）
     */
    public function save(User $user, PackingList $list, int $baseRevision, array $groups, array $assignments, ?array $itemOrder = null, array $newItems = [], array $deletedItemIds = []): array
    {
        if ($newItems === []) {
            return $this->saveLocked($user, $list, $baseRevision, $groups, $assignments, $itemOrder, [], $deletedItemIds);
        }

        // D-97・D-119・D-183：項目が増えるので、操作した本人（所有者か共同編集のメンバー）の1時間の件数に、足した件数を数える
        return $this->additionLimiter->attempt(
            $user->id,
            count($newItems),
            fn () => $this->saveLocked($user, $list, $baseRevision, $groups, $assignments, $itemOrder, $newItems, $deletedItemIds),
        );
    }

    /**
     * @param  list<array{key: string, id: int|null, name: string, check_mode: string}>  $groups
     * @param  list<array{item_id: int, group_key: string|null, above_group_key?: string|null}>  $assignments
     * @param  list<int|string>|null  $itemOrder
     * @param  list<array{key: string, name: string, group_key: string|null, above_group_key?: string|null}>  $newItems
     * @param  list<int>  $deletedItemIds
     * @return array<string, int>
     */
    private function saveLocked(User $user, PackingList $list, int $baseRevision, array $groups, array $assignments, ?array $itemOrder, array $newItems, array $deletedItemIds): array
    {
        return DB::transaction(function () use ($user, $list, $baseRevision, $groups, $assignments, $itemOrder, $newItems, $deletedItemIds) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // D-59：整理画面を開いた後にリストが変わっていたら上書きしない。応答が届かずに同じ下書きを
            // 送り直したときも、前回の保存で revision が増えているのでここで止まり、グループを重複して作らない
            if ($locked->grouping_revision !== $baseRevision) {
                throw new ApiException(ApiErrorCode::GroupingConflict, 'リストが変更されています。読み直してください。');
            }

            $currentGroups = $locked->groups()->orderBy('sort_order')->orderBy('id')->get();
            // 表示順（全体の sort_order ASC、id ASC）で読み、順番が変わったかを比べる
            $current = $locked->items()->orderBy('sort_order')->orderBy('id')->get(['id', 'group_id', 'above_group_id']);
            $currentItems = $current->pluck('group_id', 'id');
            $currentPlaces = $current->pluck('above_group_id', 'id');
            $this->ensureComplete($groups, $assignments, $itemOrder, $newItems, $deletedItemIds, $currentGroups->pluck('id')->all(), $currentItems->keys()->all());
            // D-248・D-264：旧画面が送る repeat も normal で保存する（繰り返し利用の設定はもう使わないので、項目も変えない）
            $groups = array_map(fn (array $group) => [...$group, 'check_mode' => GroupCheckMode::Normal->value], $groups);
            // D-97・D-183：親リストをロックした後で数えるので、同時に送られても上限を超えない（C-05）。
            // D-186：同じ保存で消す項目は、残らないので数えない（下書きで消してから足せる）
            if ($newItems !== [] && $currentItems->count() - count($deletedItemIds) + count($newItems) > PackingListItem::MAX_PER_LIST) {
                throw new ApiException(ApiErrorCode::ItemLimitReached, '1つのリストに入れられる項目は2,000件までです。');
            }
            // D-31・D-186：消すだけでは残りの番号を詰めない（SC-07 の削除と同じ）。消した項目を除いた今の順番と比べる
            $remainingIds = array_values(array_diff($currentItems->keys()->all(), $deletedItemIds));
            $reordered = $itemOrder !== null && ($newItems !== [] || $itemOrder !== $remainingIds);

            $keyToId = [];
            foreach ($groups as $group) {
                $keyToId[$group['key']] = $group['id'];
            }

            // 28-05：何も変わっていない保存では、revision も更新日時も変えない
            if (! $reordered && $deletedItemIds === [] && $this->isUnchanged($groups, $assignments, $currentGroups, $currentItems->all(), $currentPlaces->all(), $keyToId)) {
                return $keyToId;
            }

            // D-186：消した項目は、SC-07 の削除（API-12・38）と同じく一時削除にし、定期処理で完全に消す（D-35）。
            // 所属は変えないので、消した後に同じ保存でグループを消しても、DB（ON DELETE SET NULL）が未分類にする
            if ($deletedItemIds !== []) {
                $locked->items()->whereKey($deletedItemIds)->delete();
            }

            // D-295：消すグループの上に置いた項目は、今の順で次に残るグループの上へ付け替える（送られた置き場所は、この後で優先する）
            $removedIds = array_values(array_diff($currentGroups->modelKeys(), array_filter(array_column($groups, 'id'))));
            $this->placements->releaseGroups($locked, $removedIds);

            $byId = $currentGroups->keyBy('id');
            foreach ($groups as $index => $group) {
                $attributes = ['name' => $group['name'], 'sort_order' => $index, 'check_mode' => $group['check_mode']];
                if ($group['id'] === null) {
                    $keyToId[$group['key']] = $locked->groups()->create($attributes)->id;
                } else {
                    $byId[$group['id']]->fill($attributes)->save();
                }
            }

            // 所属が変わる持ち物だけを、移る先ごとにまとめて更新する（group_id と、未分類の置き場所だけを変える。
            // D-295：グループから未分類へ移した項目は、置き場所が送られなければいちばん下）
            $moves = [];
            foreach ($assignments as $assignment) {
                $target = $assignment['group_key'] === null ? null : $keyToId[$assignment['group_key']];
                if ($currentItems[$assignment['item_id']] !== $target) {
                    $moves[$target ?? 0][] = $assignment['item_id'];
                }
            }
            foreach ($moves as $target => $itemIds) {
                $locked->items()->whereKey($itemIds)->update(['group_id' => $target === 0 ? null : $target, 'above_group_id' => null]);
                if ($target !== 0) {
                    // D-106：空グループに持ち物が入ったら、保存していた印を外す。
                    $locked->groups()->whereKey($target)->update(['is_checked' => false]);
                }
            }

            // D-295：未分類の置き場所。送られた項目で、今と違うものだけを変える（省略したら今のまま）
            $places = [];
            foreach ($assignments as $assignment) {
                if (! array_key_exists('above_group_key', $assignment)) {
                    continue;
                }
                $above = $assignment['above_group_key'] === null ? null : $keyToId[$assignment['above_group_key']];
                if ($currentPlaces[$assignment['item_id']] !== $above) {
                    $places[$above ?? 0][] = $assignment['item_id'];
                }
            }
            foreach ($places as $above => $itemIds) {
                $locked->items()->whereKey($itemIds)->update(['above_group_id' => $above === 0 ? null : $above]);
            }

            // D-61：送られなかった既存グループは削除する。中の持ち物は、削除済みも含めて
            // DB（ON DELETE SET NULL）が未分類にする。所属を先に移してから消すので、ほかのグループへ移した項目は残る
            if ($removedIds !== []) {
                $locked->groups()->whereKey($removedIds)->delete();
            }

            if ($newItems !== []) {
                $itemOrder = $this->createNewItems($user, $locked, $newItems, $itemOrder, $keyToId, $currentItems->keys()->all());
            }

            // D-180：グループ整理で並べ替えた順番。API-19 と同じく1から振り直す
            if ($reordered) {
                $this->itemService->writeOrder($locked, $itemOrder);
            }
            $this->placements->arrange($locked);

            // D-24・D-59：実際に変わったときだけ revision を1増やし、一覧の上に戻す（increment は updated_at も更新する）
            $locked->increment('grouping_revision');

            return $keyToId;
        });
    }

    /**
     * D-183：グループ整理で足した項目を、送った所属で作る。今の項目と同じく、チェックなし・メモなしで作る。
     * 作るときの番号は item_ids の中の位置にしておき、その番号で作った項目のIDを読み戻して、
     * item_ids の key を作った項目のIDに置き換えた順番を返す（親リストをロックしているので、ほかの追加は混ざらない）。
     *
     * @param  list<array{key: string, name: string, group_key: string|null, above_group_key?: string|null}>  $newItems
     * @param  list<int|string>  $itemOrder
     * @param  array<string, int>  $keyToId  グループの key → 保存後のグループID
     * @param  list<int>  $currentItemIds  作る前からある削除していない持ち物
     * @return list<int>
     */
    private function createNewItems(User $user, PackingList $locked, array $newItems, array $itemOrder, array $keyToId, array $currentItemIds): array
    {
        $positions = [];
        foreach ($itemOrder as $index => $idOrKey) {
            if (is_string($idOrKey)) {
                $positions[$idOrKey] = $index + 1;
            }
        }

        $now = now();
        $rows = array_map(fn (array $item) => [
            'packing_list_id' => $locked->id,
            'group_id' => $item['group_key'] === null ? null : $keyToId[$item['group_key']],
            'above_group_id' => ($item['above_group_key'] ?? null) === null ? null : $keyToId[$item['above_group_key']],
            'name' => $item['name'],
            'sort_order' => $positions[$item['key']],
            'is_checked' => false,
            // D-223：足した本人を、最後に追加・変えた人にする
            'edited_by' => $user->id,
            'created_at' => $now,
            'updated_at' => $now,
        ], $newItems);
        foreach (array_chunk($rows, 500) as $chunk) {
            PackingListItem::insert($chunk);
        }

        // D-106：空だったグループに項目が入ったら、空のときのチェックの記録を外す
        $filledGroupIds = array_values(array_unique(array_filter(array_column($rows, 'group_id'))));
        if ($filledGroupIds !== []) {
            $locked->groups()->whereKey($filledGroupIds)->update(['is_checked' => false]);
        }

        $createdIds = $locked->items()->whereKeyNot($currentItemIds)->pluck('id', 'sort_order');

        return array_map(
            fn (int|string $idOrKey) => is_string($idOrKey) ? $createdIds[$positions[$idOrKey]] : $idOrKey,
            $itemOrder,
        );
    }

    /**
     * 06_API一覧「キーと削除の意味」「所属の完全性」：グループIDはこのリストのものだけ。
     * 所属は、このリストの削除していない持ち物すべてを1件ずつ含むこと。違えば全体を拒否する。
     * 項目の順番（D-180）も、送ったときは同じく全有効持ち物を1件ずつ含むこと（V-10）。
     * D-183：新しい項目を足すときは、項目の順番に新しい項目の key もすべて1件ずつ含むこと。
     * D-186：消す項目は、このリストの削除していない項目だけ。所属・項目の順番は、消す項目を除いた残りを1件ずつ含むこと。
     *
     * @param  list<array{key: string, id: int|null, name: string, check_mode: string}>  $groups
     * @param  list<array{item_id: int, group_key: string|null, above_group_key?: string|null}>  $assignments
     * @param  list<int|string>|null  $itemOrder
     * @param  list<array{key: string, name: string, group_key: string|null, above_group_key?: string|null}>  $newItems
     * @param  list<int>  $deletedItemIds
     * @param  list<int>  $currentGroupIds
     * @param  list<int>  $activeItemIds
     */
    private function ensureComplete(array $groups, array $assignments, ?array $itemOrder, array $newItems, array $deletedItemIds, array $currentGroupIds, array $activeItemIds): void
    {
        $errors = [];
        foreach ($groups as $index => $group) {
            if ($group['id'] !== null && ! in_array($group['id'], $currentGroupIds, true)) {
                $errors["groups.{$index}.id"] = [__('validation.grouping.reload')];
            }
        }

        // D-295：グループの中に入れる項目に、未分類の置き場所は付けられない
        foreach (['assignments' => $assignments, 'new_items' => $newItems] as $field => $entries) {
            foreach ($entries as $entry) {
                if ($entry['group_key'] !== null && ($entry['above_group_key'] ?? null) !== null) {
                    $errors[$field] = [__('validation.grouping.reload')];
                }
            }
        }

        // 別の端末ですでに消した項目・ほかのリストの項目は、読み直してもらう
        if (array_diff($deletedItemIds, $activeItemIds) !== []) {
            $errors['deleted_item_ids'] = [__('validation.grouping.reload')];
        }
        $activeItemIds = array_values(array_diff($activeItemIds, $deletedItemIds));

        $sentItemIds = array_column($assignments, 'item_id');
        sort($sentItemIds);
        sort($activeItemIds);
        if ($sentItemIds !== $activeItemIds) {
            $errors['assignments'] = [__('validation.grouping.reload')];
        }

        if ($itemOrder !== null || $newItems !== []) {
            $orderIds = array_values(array_filter($itemOrder ?? [], 'is_int'));
            $orderKeys = array_values(array_filter($itemOrder ?? [], 'is_string'));
            $newKeys = array_column($newItems, 'key');
            sort($orderIds);
            sort($orderKeys);
            sort($newKeys);
            if ($itemOrder === null || $orderIds !== $activeItemIds || $orderKeys !== $newKeys) {
                $errors['item_ids'] = [__('validation.custom.item_ids.list')];
            }
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }
    }

    /**
     * @param  list<array{key: string, id: int|null, name: string, check_mode: string}>  $groups
     * @param  list<array{item_id: int, group_key: string|null, above_group_key?: string|null}>  $assignments
     * @param  Collection<int, PackingListGroup>  $currentGroups  表示順
     * @param  array<int, int|null>  $currentItems  持ち物ID → 今の group_id
     * @param  array<int, int|null>  $currentPlaces  持ち物ID → 今の above_group_id（D-295）
     * @param  array<string, int|null>  $keyToId
     */
    private function isUnchanged(array $groups, array $assignments, $currentGroups, array $currentItems, array $currentPlaces, array $keyToId): bool
    {
        if (count($groups) !== $currentGroups->count()) {
            return false;
        }

        foreach ($groups as $index => $group) {
            $current = $currentGroups[$index];
            if ($group['id'] !== $current->id || $group['name'] !== $current->name || $current->sort_order !== $index
                || $group['check_mode'] !== $current->check_mode->value) {
                return false;
            }
        }

        foreach ($assignments as $assignment) {
            $target = $assignment['group_key'] === null ? null : $keyToId[$assignment['group_key']];
            if ($currentItems[$assignment['item_id']] !== $target) {
                return false;
            }
            if (array_key_exists('above_group_key', $assignment)) {
                $above = $assignment['above_group_key'] === null ? null : $keyToId[$assignment['above_group_key']];
                if ($currentPlaces[$assignment['item_id']] !== $above) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * API-36 グループの順番を保存する（F-24、D-98）。SC-07 で見出しを動かしたとき、
     * 送られた順に sort_order を0から振り直す。持ち物の所属・チェックは変えない。
     * D-295：見出しが未分類の項目を越えたときは、置き場所の変わった項目を placements で受け取る。
     * 省略した項目は、今のグループのすぐ上のまま（グループと一緒に動く）。
     *
     * @param  list<int>  $groupIds  同じリストの全グループのID（新しい順）
     * @param  list<array{item_id: int, above_group_id: int|null}>  $placements
     */
    public function reorderGroups(PackingList $list, array $groupIds, array $placements = []): void
    {
        DB::transaction(function () use ($list, $groupIds, $placements) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // V-18：ロックした後で、同じリストの全グループを1回ずつ含むか確かめる。違えば何も変えない
            $currentIds = $locked->groups()->pluck('id')->sort()->values()->all();
            $sentIds = collect($groupIds)->sort()->values()->all();
            if ($sentIds !== $currentIds) {
                throw ValidationException::withMessages([
                    'group_ids' => [__('validation.custom.group_ids.list')],
                ]);
            }
            // D-295：同じリストの未分類の項目と、同じリストのグループだけ。違えば全体を拒否する
            $itemIds = array_column($placements, 'item_id');
            $aboveIds = array_filter(array_column($placements, 'above_group_id'));
            if (array_diff($aboveIds, $groupIds) !== []
                || $locked->items()->whereNull('group_id')->whereKey($itemIds)->count() !== count($itemIds)) {
                throw ValidationException::withMessages([
                    'placements' => [__('validation.custom.group_ids.list')],
                ]);
            }

            // グループは1リスト20件までなので、1件ずつ更新する
            foreach ($groupIds as $index => $groupId) {
                $locked->groups()->whereKey($groupId)->update(['sort_order' => $index]);
            }
            foreach (collect($placements)->groupBy(fn (array $placement) => $placement['above_group_id'] ?? 0) as $aboveId => $placed) {
                $locked->items()->whereKey($placed->pluck('item_id')->all())
                    ->update(['above_group_id' => $aboveId === 0 ? null : $aboveId]);
            }
            $this->placements->arrange($locked);

            // D-24・D-59：構造が変わったので revision を増やし、更新日時も新しくする
            $locked->increment('grouping_revision');
        });
    }

    /**
     * API-44 グループの名前・非表示を変える（D-109・D-250）。送られた項目だけを変え、持ち物の所属・順番は変えない。
     * check_mode は旧画面との互換用で、repeat が来ても normal で保存する（D-248・D-264）。
     *
     * @param  array{name?: string, check_mode?: string, is_hidden?: bool}  $changes
     */
    public function update(PackingListGroup $group, array $changes): PackingListGroup
    {
        return DB::transaction(function () use ($group, $changes) {
            // 整理（API-30）・並べ替えと同じ親リストをロックし、その後で同名を確かめる
            $locked = PackingList::whereKey($group->packing_list_id)->lockForUpdate()->firstOrFail();
            $target = $locked->groups()->whereKey($group->id)->firstOrFail();
            // D-248・D-264：旧画面が送る repeat も normal のまま保存する（項目の設定も変えない）。
            // ほかに変更がなければ、版も更新日時も変えない
            if (($changes['check_mode'] ?? null) === GroupCheckMode::Repeat->value) {
                $changes['check_mode'] = GroupCheckMode::Normal->value;
            }
            $target->fill($changes);

            // 同じ名前・同じ設定のままなら、revision も更新日時も変えない（28-05 の変化なしの保存と同じ）
            if (! $target->isDirty()) {
                return $target;
            }

            // D-250：非表示だけの変更は、チェックと同じく版も更新日時も変えない。
            // 所属・順番は変わらないので、開いたままの SC-09 の保存（API-30）とも食い違わない
            if (! $target->isDirty(['name', 'check_mode'])) {
                $target->save();

                return $target;
            }

            if ($target->isDirty('name')) {
                // D-57：同じリストのほかのグループと同名は不可。照合順序に頼らず、PHP で完全一致を比べる
                $taken = $locked->groups()->whereKeyNot($target->id)->pluck('name')
                    ->contains(fn (string $other) => $other === $target->name);
                if ($taken) {
                    throw ValidationException::withMessages([
                        'name' => [__('validation.group_name.duplicate')],
                    ]);
                }
            }

            $target->save();
            // D-59・D-109：グループの変更なので revision を増やし、開いたままの SC-09 が古い内容で上書きしないようにする。
            // D-24：一覧の上に戻す（increment は updated_at も更新する）
            $locked->increment('grouping_revision');

            return $target;
        });
    }

    /**
     * API-75 項目をグループにする（D-166）。SC-07 の項目の「…」の「グループにする」から呼ぶ。
     * その項目の名前で空のグループを作り、項目は見出しに変わるので一時削除する（戻す候補にはしない）。
     * グループの中の項目ならそのグループのすぐ下、グループの間・上に置いた項目（D-295）ならその場所、
     * いちばん下の未分類の項目なら名前付きグループの最後に置く。
     * ほかの項目の所属・順番は変えない（中へ入れるのは利用者が長押しで行う）。
     */
    public function convertItemToGroup(PackingListItem $item): PackingListGroup
    {
        return DB::transaction(function () use ($item) {
            $locked = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();

            // 同時に削除・グループにされていたら存在しない項目と同じ404にし、グループを二重に作らない
            $target = $locked->items()->whereKey($item->id)->first()
                ?? throw (new ModelNotFoundException)->setModel(PackingListItem::class);
            $this->ensureGroupCanBeNamed($locked, $target->name);

            // 項目があった所の近くに出す。グループの中からなら、そのグループのすぐ下へ入れるため後ろのグループを1つずつずらす
            $from = $target->group_id === null ? null : $locked->groups()->whereKey($target->group_id)->first();
            // D-295：グループの間・上に置いた項目は、すぐ下のグループの前に入れる
            $below = $target->above_group_id === null ? null : $locked->groups()->whereKey($target->above_group_id)->first();
            if ($from !== null) {
                $sortOrder = $from->sort_order + 1;
                $locked->groups()->where('sort_order', '>', $from->sort_order)->increment('sort_order');
            } elseif ($below !== null) {
                $sortOrder = $below->sort_order;
                $locked->groups()->where('sort_order', '>=', $below->sort_order)->increment('sort_order');
            } else {
                $sortOrder = (int) ($locked->groups()->max('sort_order') ?? -1) + 1;
            }

            // D-106・D-122：新しいグループのチェックは付けず、チェックの動きは「通常」（DB の既定値）
            $group = $locked->groups()->create(['name' => $target->name, 'sort_order' => $sortOrder]);
            if ($below !== null) {
                // 同じ場所でこの項目より前にあった項目は、新しいグループの上に残す（後ろの項目は、新しいグループの下になる）
                $locked->items()->where('above_group_id', $below->id)
                    ->where(fn ($query) => $query->where('sort_order', '<', $target->sort_order)
                        ->orWhere(fn ($same) => $same->where('sort_order', $target->sort_order)->where('id', '<', $target->id)))
                    ->update(['above_group_id' => $group->id]);
            }
            $target->delete();

            // D-24・D-59：構造の変更なので revision を増やし、一覧の上に戻す（increment は updated_at も更新する）
            $locked->increment('grouping_revision');

            return $group->refresh();
        });
    }

    /**
     * API-76 グループを項目にする（D-166）。SC-07 の見出しの「…」の「項目にする」から呼ぶ。
     * 見出しの名前で項目を作ってグループに入っていない項目の最後に置き、中の項目をチェックのまま、元の順でその後ろへ移す。
     * グループは削除する。項目が1件増えるので、追加の回数（D-97）に数え、安全上限を確かめる。
     *
     * @return array{item: PackingListItem, items: Collection<int, PackingListItem>}
     */
    public function convertGroupToItem(User $user, PackingListGroup $group): array
    {
        // D-97・D-119：項目が増えるので、操作した本人（所有者か共同編集のメンバー）の1時間の件数に数える
        return $this->additionLimiter->attempt($user->id, 1, fn () => DB::transaction(function () use ($user, $group) {
            $locked = PackingList::whereKey($group->packing_list_id)->lockForUpdate()->firstOrFail();

            // 同時に削除・項目にされていたら存在しないグループと同じ404にし、項目を二重に作らない
            $target = $locked->groups()->whereKey($group->id)->first()
                ?? throw (new ModelNotFoundException)->setModel(PackingListGroup::class);

            // D-97：親リストをロックした後で数えるので、同時に送られても上限を超えない（C-05）
            if ($locked->items()->count() + 1 > PackingListItem::MAX_PER_LIST) {
                throw new ApiException(ApiErrorCode::ItemLimitReached, '1つのリストに入れられる項目は2,000件までです。');
            }

            // API-10 と同じく、削除していない項目の最大値＋1（グループに入っていない項目の最後）
            $headSortOrder = (int) $locked->items()->max('sort_order') + 1;
            $item = $locked->items()->make(['name' => $target->name, 'sort_order' => $headSortOrder]);
            // D-223：項目にした本人を、最後に追加・変えた人にする
            $item->edited_by = $user->id;
            $item->save();

            // 中の項目は、間の番号を保ったまま見出しの項目の後ろへずらす（元の順のまま。チェックと日時は変えない、D-60）。
            // 削除済みの項目は、グループを消すと DB（ON DELETE SET NULL）がグループの外にする
            $inside = $locked->items()->where('group_id', $target->id);
            $firstSortOrder = (clone $inside)->min('sort_order');
            $movedIds = (clone $inside)->pluck('id');
            if ($firstSortOrder !== null) {
                $offset = $headSortOrder + 1 - (int) $firstSortOrder;
                (clone $inside)->update([
                    'group_id' => null,
                    'sort_order' => DB::raw('sort_order + '.$offset),
                ]);
            }
            // D-295：この見出しの上に置いた項目は、次のグループの上へ付け替えて場所を変えない
            $this->placements->releaseGroups($locked, [$target->id]);
            $target->delete();

            // D-24・D-59：構造の変更なので revision を増やし、一覧の上に戻す（increment は updated_at も更新する）
            $locked->increment('grouping_revision');

            return [
                'item' => $item->refresh(),
                'items' => $locked->items()->whereKey($movedIds)->orderBy('sort_order')->get(),
            ];
        }));
    }

    /**
     * 項目の名前でグループを作れるか（API-75）。持ち物名とグループ名は同じ1〜100文字・改行なしなので（D-57）、
     * 予約名・同名・件数だけを確かめる。同名は照合順序に頼らず、PHP で完全一致を比べる（API-44 と同じ）
     */
    private function ensureGroupCanBeNamed(PackingList $locked, string $name): void
    {
        $names = $locked->groups()->pluck('name');
        if ($name === PackingListGroup::RESERVED_NAME) {
            throw ValidationException::withMessages([
                'name' => [__('validation.group_name.not_in')],
            ]);
        }
        if ($names->contains(fn (string $other) => $other === $name)) {
            throw ValidationException::withMessages([
                'name' => [__('validation.group_name.duplicate')],
            ]);
        }
        if ($names->count() >= PackingListGroup::MAX_PER_LIST) {
            throw ValidationException::withMessages([
                '_form' => [__('validation.group_from_item.limit')],
            ]);
        }
    }
}
