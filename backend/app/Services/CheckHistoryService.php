<?php

namespace App\Services;

use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;

/**
 * D-249（利用者が案から選んだ）：項目のチェックの履歴。D-264 で繰り返し利用の設定をやめ、すべての項目で記録する。
 * チェックを付けたとき（API-11・37）に記録し、項目ごとに新しい順で PackingListItemCheck::MAX_PER_ITEM 件まで残す。
 * 親リストをロックしたトランザクションの中で呼ぶ（同じ項目のチェックが同時に届いても混ざらない）。
 * D-283：利用者が1件ずつ消せる（API-97）。消した後は、項目の最後のチェックとその1つ前を、残った履歴に合わせる。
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
     * D-283：項目の最後のチェックとその1つ前（last_checked_at・previous_checked_at）が履歴になければ、行として足す。
     * 履歴を番号で1件消す前に呼ぶ。消した後に残りの履歴から入れ直しても、行のないチェックを失わない。
     */
    public function ensureRecorded(PackingListItem $item): void
    {
        $recorded = $item->checks()->get(['checked_at'])
            ->map(fn (PackingListItemCheck $check) => $check->checked_at->getTimestamp())->all();

        $rows = [];
        // 古いほう（1つ前）から足し、番号の順を日時の順にそろえる
        foreach ([[$item->previous_checked_at, $item->previous_checked_by], [$item->last_checked_at, $item->checked_by]] as [$at, $by]) {
            if ($at !== null && ! in_array($at->getTimestamp(), $recorded, true)) {
                $rows[] = ['packing_list_item_id' => $item->id, 'checked_at' => $at, 'checked_by' => $by];
                $recorded[] = $at->getTimestamp();
            }
        }
        if ($rows !== []) {
            PackingListItemCheck::insert($rows);
        }
    }

    /**
     * D-283：いちばん新しい履歴。同じ日時なら、後から記録したほう（API-91 の先頭と同じ）。
     */
    public function latestOf(PackingListItem $item): ?PackingListItemCheck
    {
        return $item->checks()->orderByDesc('checked_at')->orderByDesc('id')->first();
    }

    /**
     * D-283：履歴を消した後、項目の最後のチェックとその1つ前を、残った履歴の新しい2件に合わせる（保存は呼ぶ側）。
     * 残っていなければ空にする（一度もチェックしていない項目と同じになる）。
     * 消した履歴が、1分以内の押し間違いの戻し（D-122）で戻ってこないようにするため、1つ前も必ず入れ直す。
     */
    public function syncItem(PackingListItem $item): void
    {
        $newest = $item->checks()->orderByDesc('checked_at')->orderByDesc('id')->limit(2)->get();

        $item->last_checked_at = $newest->get(0)?->checked_at;
        $item->checked_by = $newest->get(0)?->checked_by;
        $item->previous_checked_at = $newest->get(1)?->checked_at;
        $item->previous_checked_by = $newest->get(1)?->checked_by;
    }

    /**
     * D-283：この人が消せる履歴か。今の所有者・メンバーのうち、ほかの人が付けた履歴だけは消せない。
     * 自分の履歴と、持ち主が今のリストにいない履歴（抜けた・外された・退会した人、付けた人の記録がないもの）は消せる。
     * 行のない履歴（API-91 が最後のチェックから補ったもの）は、番号で指定できないので消せない。
     *
     * @param  Collection<int, int>  $memberIds  今の所有者とメンバーの利用者ID。個人用のリストでは空
     */
    public static function canDelete(PackingListItemCheck $check, User $user, Collection $memberIds): bool
    {
        return $check->exists
            && ($check->checked_by === null || $check->checked_by === $user->id || ! $memberIds->contains($check->checked_by));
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
