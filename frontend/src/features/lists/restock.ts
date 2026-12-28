import type { PackingListItem } from "@/types/api";
import { daysSinceChecked } from "./lastChecked";
import { sameLabelKey } from "./sameItems";
import { isOnList } from "./shownContents";

// D-278：買い足し候補に出す件数と、「もっと見る（n件）」を押す前に出す件数（「最近買ったもの」D-273 と同じ）
export const RESTOCK_MAX = 20;
export const RESTOCK_INITIAL = 5;

/** D-278：普段の購入間隔の表示。「約4日ごと」。週や月には直さず、いつも日数で出す（小数は四捨五入） */
export function purchaseIntervalLabel(intervalDays: number): string {
  return `約${Math.round(intervalDays)}日ごと`;
}

/**
 * D-278：そろそろ買う時期か。前回から、普段の間隔の80%たったら始まり、2倍を超えたら終わる（買わなくなったものを出し続けない）。
 * 丸める前の間隔で比べる。80% は小数の誤差（35 × 0.8 など）を避けるため、10倍して比べる
 */
export function isRestockTime(
  daysSinceLast: number,
  intervalDays: number,
): boolean {
  return (
    daysSinceLast * 10 >= intervalDays * 8 && daysSinceLast <= intervalDays * 2
  );
}

/**
 * D-278（利用者が案から選んだ）：買い足し候補。前回のチェックと普段の購入間隔から、そろそろ買う時期の項目を選ぶ。
 * D-286・D-287：買い物以外のくり返し使うリストでも、同じ決まり（80%〜2倍・並び・件数）で選び、見出しを「そろそろやること」にする。
 * 普段の間隔に対して日数がたった割合の大きい順（同じならリストの順）に、20件まで。
 * 同じ商品（名前とメモが同じ。D-284 と同じ比べ方で、一部だけ合うものは別。グループは見ない）の項目があるときは、
 * 最後に買った1つだけで決め、どれかが今のリストにある（見えていて、チェックが外れている）なら出さない。
 * 履歴・購入間隔は合算しない。
 * メモが違えば（片方だけメモがある場合も）別の商品として、それぞれで決める（D-284、利用者の指示。名前だけで比べると、
 * 「おしりふき（自宅用）」を買ったばかりのときに「おしりふき（保育園用）」が出なくなる）。
 * 候補にはグループの見出しがないので、グループだけが違う同じ商品は1件にまとめる。
 * 渡すのは、隠したグループの中を除いた項目（リストの順、D-293）。項目だけを隠したものは、今のリストにない項目として
 * 候補に入れる（チェックが外れていても。D-285）
 */
export function restockCandidates(
  items: PackingListItem[],
  // 日本時間の今日（tokyoDayKey の形）
  todayKey: string,
): PackingListItem[] {
  const due = items.flatMap((item, index) => {
    const interval = item.purchase_interval_days ?? null;
    if (isOnList(item) || item.last_checked_at === null || interval === null) {
      return [];
    }
    const days = daysSinceChecked(item.last_checked_at, todayKey);
    return isRestockTime(days, interval)
      ? [{ item, index, ratio: days / interval }]
      : [];
  });
  if (due.length === 0) return [];

  // 商品（名前とメモ）ごとの、最後に買った項目。今のリストにある商品は null
  const latestByProduct = new Map<string, PackingListItem | null>();
  for (const item of items) {
    const key = sameLabelKey(item);
    const latest = latestByProduct.get(key);
    if (isOnList(item)) {
      latestByProduct.set(key, null);
    } else if (
      latest === undefined ||
      (latest !== null && checkedTime(item) > checkedTime(latest))
    ) {
      latestByProduct.set(key, item);
    }
  }

  return due
    .filter(({ item }) => latestByProduct.get(sameLabelKey(item)) === item)
    .sort((a, b) => b.ratio - a.ratio || a.index - b.index)
    .slice(0, RESTOCK_MAX)
    .map(({ item }) => item);
}

function checkedTime(item: PackingListItem): number {
  return item.last_checked_at === null ? 0 : Date.parse(item.last_checked_at);
}
