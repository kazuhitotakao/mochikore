<?php

namespace App\Services;

use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;

/**
 * D-249（利用者が案から選んだ）：項目のチェックの履歴。D-264 で繰り返し利用の設定をやめ、すべての項目で記録する。
 * チェックを付けたとき（API-11・37）に記録し、項目ごとに新しい順で PackingListItemCheck::MAX_PER_ITEM 件まで残す。
 * 親リストをロックしたトランザクションの中で呼ぶ（同じ項目のチェックが同時に届いても混ざらない）。
 */
class CheckHistoryService
{
    /**
     * 今チェックを付けた項目を記録する。1つ前のチェック（previous_checked_at）がまだ履歴になければ、
     * 先にそれも残す（記録を始める前のチェックを、次のチェックで失わないため、D-242・D-264）。
     *
     * @param  iterable<PackingListItem>  $items  last_checked_at・previous_checked_at を付けた後の値にした項目
     */
    public function record(iterable $items, int $userId): void
    {
        $items = collect($items)->filter(fn (PackingListItem $item) => $item->last_checked_at !== null)->values();
        if ($items->isEmpty()) {
            return;
        }

        $ids = $items->map(fn (PackingListItem $item) => $item->id)->all();
        $recorded = PackingListItemCheck::whereIn('packing_list_item_id', $ids)->get(['packing_list_item_id', 'checked_at'])
            ->groupBy('packing_list_item_id')
            ->map(fn (Collection $checks) => $checks->map(fn (PackingListItemCheck $check) => $check->checked_at->getTimestamp())->all());

        $rows = [];
        foreach ($items as $item) {
            $previous = $item->previous_checked_at;
            if ($previous !== null && ! in_array($previous->getTimestamp(), $recorded->get($item->id, []), true)) {
                $rows[] = ['packing_list_item_id' => $item->id, 'checked_at' => $previous, 'checked_by' => $item->previous_checked_by];
            }
            $rows[] = ['packing_list_item_id' => $item->id, 'checked_at' => $item->last_checked_at, 'checked_by' => $userId];
        }
        PackingListItemCheck::insert($rows);

        $this->keepNewest($ids);
    }

    /**
     * D-122：付けてから1分以内に1件ずつ外した（押し間違いとして前の記録へ戻した）ときは、そのチェックの記録を消す。
     * D-270：戻した前回のさらに1つ前（previous_checked_at）は空になっているので、履歴から入れ直す。
     * 空のままだと、2回以上チェックした項目が次のチェックまで「いつもの」（SC-08）から消えるため。
     * 呼ぶ前に、項目の last_checked_at を戻した後の値で保存しておく。
     */
    public function forget(PackingListItem $item, CarbonInterface $checkedAt): void
    {
        $item->checks()->where('checked_at', $checkedAt)->delete();

        if ($item->last_checked_at === null) {
            return;
        }
        $older = $item->checks()->where('checked_at', '<', $item->last_checked_at)
            ->orderByDesc('checked_at')->orderByDesc('id')->first();
        if ($older !== null) {
            $item->previous_checked_at = $older->checked_at;
            $item->previous_checked_by = $older->checked_by;
            $item->save();
        }
    }

    /**
     * API-91：新しい順の履歴。最後のチェック（last_checked_at）が履歴にないとき（記録を始める前のチェック、
     * 貼り付けてチェック済みで足したとき）は、それも1件として先頭に出す（D-242・D-264）。
     *
     * @return Collection<int, PackingListItemCheck>
     */
    public function historyOf(PackingListItem $item): Collection
    {
        $checks = $item->checks()->orderByDesc('checked_at')->orderByDesc('id')
            ->limit(PackingListItemCheck::MAX_PER_ITEM)->get()->toBase();

        $last = $item->last_checked_at;
        if ($last !== null && ! $checks->contains(fn (PackingListItemCheck $check) => $check->checked_at->equalTo($last))) {
            $checks->prepend((new PackingListItemCheck)->forceFill(['checked_at' => $last, 'checked_by' => $item->checked_by]));
        }

        return $checks->sortByDesc(fn (PackingListItemCheck $check) => $check->checked_at->getTimestamp())
            ->take(PackingListItemCheck::MAX_PER_ITEM)->values();
    }

    /**
     * 項目ごとに新しい順で MAX_PER_ITEM 件を残し、それより古いものを消す。
     *
     * @param  list<int>  $itemIds
     */
    private function keepNewest(array $itemIds): void
    {
        $stale = PackingListItemCheck::whereIn('packing_list_item_id', $itemIds)
            ->orderByDesc('checked_at')->orderByDesc('id')->get(['id', 'packing_list_item_id'])
            ->groupBy('packing_list_item_id')
            ->flatMap(fn (Collection $checks) => $checks->slice(PackingListItemCheck::MAX_PER_ITEM)->modelKeys());

        if ($stale->isNotEmpty()) {
            PackingListItemCheck::whereKey($stale->all())->delete();
        }
    }
}
