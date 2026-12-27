<?php

namespace App\Services;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use Illuminate\Support\Collection;

/**
 * D-278（利用者が案から選んだ）：項目の、普段の購入間隔（何日ごとか）。買い物以外のリストでは、チェックの間隔。
 * D-286：計算するのは「くり返し使うリスト」（PackingList::isRecurring）だけ。オフのリストでは履歴も読まない。
 * チェックした日を購入日の目安とし、チェックの履歴（D-249・D-264）から読むたびに計算する。DB には保存しない
 * （押し間違いの取り消し・複製・移動でも食い違わず、計算方法を変えても作り直しがいらない）。
 */
class PurchaseIntervalService
{
    /** 計算に使う、異なる購入日の最も少ない数。これより少なければ出さない */
    public const MIN_DAYS = 3;

    /** 計算に使う間隔の数（新しいほうから）。買う頻度が変わっても3回ほどで追いつく */
    public const MAX_INTERVALS = 5;

    /** 何倍までの違いなら、同じくらいの間隔とみなすか（間隔が2つなら互いに、3つ以上なら中央値と比べる） */
    private const MAX_RATIO = 1.5;

    /**
     * 項目のID → 普段の購入間隔（0.5日刻みの日数）。計算できない項目は入れない。くり返し使うリストでなければ空（D-286）。
     * 項目の数にかかわらず、履歴は1回の問い合わせでまとめて読む。
     * 使うのはチェックの履歴の画面（API-91、CheckHistoryService::historyOf）と同じ記録で、
     * 最後のチェック（last_checked_at）が履歴になければ、それも1件として数える。
     *
     * @param  iterable<PackingListItem>  $items  このリストの項目
     * @return Collection<int, float>
     */
    public function forItems(PackingList $list, iterable $items): Collection
    {
        // 日時は日本時間で保存している（アプリの時刻が Asia/Tokyo）ので、日付の部分がそのまま日本の日付になる（D-89）。
        // 項目の数だけ日時の部品を作ると、項目が多いリストの表示が遅くなるため、保存している文字から日付を取り出す
        $days = [];
        foreach ($items as $item) {
            $lastCheckedAt = $item->getAttributes()['last_checked_at'] ?? null;
            if ($lastCheckedAt !== null) {
                $days[$item->id] = [substr((string) $lastCheckedAt, 0, 10)];
            }
        }
        if ($days === [] || ! $list->isRecurring()) {
            return collect();
        }

        $recorded = PackingListItemCheck::whereIntegerInRaw('packing_list_item_id', array_keys($days))
            ->toBase()->selectRaw('packing_list_item_id, DATE(checked_at) as day')->get();
        foreach ($recorded as $check) {
            $days[$check->packing_list_item_id][] = $check->day;
        }

        return collect($days)->map(self::intervalOf(...))->filter(fn (?float $interval) => $interval !== null);
    }

    /**
     * 購入日（「2026-12-18」の形）から、直近の購入間隔の中央値を出す。偶数個なら中央の2つの平均（0.5日刻み）。
     * 同じ日の複数回は1回に数える。購入日が3日に足りない・間隔が不規則なら null（無理に候補へ出さない）。
     *
     * @param  list<string>  $days  順番は問わない
     */
    public static function intervalOf(array $days): ?float
    {
        $days = array_unique($days);
        rsort($days);
        $days = array_slice($days, 0, self::MAX_INTERVALS + 1);
        if (count($days) < self::MIN_DAYS) {
            return null;
        }

        // 時差のない UTC の0時どうしで引き、日数にする
        $numbers = array_map(fn (string $day) => intdiv((int) strtotime($day.' UTC'), 86400), $days);
        $intervals = [];
        for ($i = 1; $i < count($numbers); $i++) {
            $intervals[] = $numbers[$i - 1] - $numbers[$i];
        }
        sort($intervals);

        $count = count($intervals);
        $median = ($intervals[intdiv($count - 1, 2)] + $intervals[intdiv($count, 2)]) / 2;

        return self::isRegular($intervals, $median) ? (float) $median : null;
    }

    /**
     * 規則的に買っているか（利用者が決めた。候補の数より、出した候補の納得感を優先する）。
     * 間隔が2つだけなら、長いほうが短いほうの1.5倍以内。
     * 3つ以上なら、過半数が中央値の1.5分の1〜1.5倍に入る（旅行などで1回空いても、普段の間隔を保つ。
     * 4・12・20日や 4・8・12・20日、7・7・15・15日のようにばらばらなら出さない）。
     *
     * @param  list<int>  $intervals  短い順
     */
    private static function isRegular(array $intervals, float $median): bool
    {
        if (count($intervals) === 2) {
            return $intervals[1] <= $intervals[0] * self::MAX_RATIO;
        }

        // 割り算を避け、掛け算だけで比べる（0.5日刻みの値と1.5なので、小数の誤差が出ない）
        $near = array_filter($intervals, fn (int $interval) => $interval * self::MAX_RATIO >= $median && $interval <= $median * self::MAX_RATIO);

        return count($near) * 2 > count($intervals);
    }
}
