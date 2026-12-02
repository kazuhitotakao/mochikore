<?php

namespace App\Services;

use App\Enums\ListSort;
use App\Models\PackingList;
use App\Models\PackingListSortOrder;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * D-170：自分のリスト一覧（SC-05）の並び順と、自分で並べた順。どちらも本人だけのもので、
 * 共同編集のほかのメンバーの一覧と、リストの更新日時は変えない。
 * 同じ人の並び順の変更と並べ替えが重なっても順番が混ざらないよう、本人の行をロックしてから行う。
 */
class ListOrderService
{
    /**
     * API-77 並び順を変える。「自分で並べた順」に切り替えたときは、まだ並べていないリストを、
     * それまでの並び順のまま一番上に入れる（初めて選んだときは、それまでの並びがそのまま自分で並べた順になる）。
     */
    public function changeSort(User $user, ListSort $sort): void
    {
        DB::transaction(function () use ($user, $sort) {
            $locked = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $previous = $locked->list_sort;
            if ($previous === $sort) {
                return;
            }

            if ($sort === ListSort::Custom) {
                $lists = PackingList::accessibleBy($locked)
                    ->select('packing_lists.id', 'packing_lists.created_at', 'packing_lists.updated_at')
                    ->inIndexOrder($locked, $previous)
                    ->get();
                [$placed, $unplaced] = $lists->partition(fn (PackingList $list) => $list->sort_order !== null);
                $this->writeOrder($locked, $unplaced->pluck('id')
                    ->concat($placed->sortBy('sort_order')->pluck('id'))
                    ->all());
            }

            $locked->list_sort = $sort;
            $locked->save();
        });
    }

    /**
     * API-78 自分で並べた順を保存する。今見られないリスト（ほかの人に削除された・外されたなど）は外し、
     * 残りを送られた順にする。送られなかった見られるリストは、まだ並べていないリスト（一番上）になる。
     *
     * @param  list<int>  $listIds
     */
    public function reorder(User $user, array $listIds): void
    {
        DB::transaction(function () use ($user, $listIds) {
            $locked = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $accessible = PackingList::accessibleBy($locked)
                ->whereIn('id', $listIds)
                ->pluck('id')
                ->flip();

            $this->writeOrder($locked, array_values(array_filter(
                $listIds,
                fn (int $id) => $accessible->has($id),
            )));
        });
    }

    /**
     * 本人の位置をすべて書き直す。並べたリストは上から 0, 1, 2… にする。
     *
     * @param  list<int>  $listIds
     */
    private function writeOrder(User $user, array $listIds): void
    {
        PackingListSortOrder::where('user_id', $user->id)->delete();

        $now = now();
        PackingListSortOrder::insert(array_map(fn (int $index) => [
            'user_id' => $user->id,
            'packing_list_id' => $listIds[$index],
            'sort_order' => $index,
            'created_at' => $now,
            'updated_at' => $now,
        ], array_keys($listIds)));
    }
}
