import type { PackingListGroup, PackingListItem } from "@/types/api";
import {
  gatherSame,
  mergeSameItems,
  purchaseKey,
  sameItemKey,
} from "./sameItems";

// D-277：追加欄に出す候補の数
export const PURCHASE_SUGGESTIONS_MAX = 3;

export type PurchaseCandidate = {
  item: PackingListItem;
  // 同じ名前の項目を見分けるための、入っているグループの名前。グループの外なら null
  groupName: string | null;
  // 今日のリストにある（この項目か、見分けのつかない同じ項目のチェックが外れている）。「追加済み」として出し、押せない
  added: boolean;
};

// 合い方の順。同じ名前・前から合う・途中に含む
function matchRank(key: string, input: string): number | null {
  if (key === input) return 0;
  if (key.startsWith(input)) return 1;
  return key.includes(input) ? 2 : null;
}

/**
 * D-277（利用者が案から選んだ）：買い物のリストの追加欄に出す、入力に合うこのリストの項目。3件まで。
 * チェック済みの項目（買って、今日のリストにないもの）は、押すとチェックを外して戻す（新しい項目を作らず、チェックの履歴を
 * 同じ項目に続ける）。チェックが外れている項目は「追加済み」として出し、同じ項目をもう1つ作る前に気づけるようにする。
 * 名前の一部が合えば出し、同じ名前・前から合う・途中に含むの順。同じ順の中では、戻せる項目を先に、前回のチェックが新しい順に並べる。
 * 渡すのは非表示を除いた項目・グループ（D-250、「いつもの」と同じ）。
 * D-284：見分けのつかない同じ項目（グループ・名前・メモが同じ）は、最後にチェックした1行にまとめる。その中に今日のリストに
 * あるものがあれば「追加済み」。同じ合い方・同じ状態の中では、同じ名前（メモ・グループが違うもの）を隣に寄せる
 */
export function purchaseSuggestions(
  groups: PackingListGroup[],
  items: PackingListItem[],
  input: string,
): PurchaseCandidate[] {
  const wanted = purchaseKey(input);
  if (wanted === "") return [];
  const groupNames = new Map(groups.map((group) => [group.id, group.name]));
  const matched = items.filter(
    (item) => matchRank(purchaseKey(item.name), wanted) !== null,
  );
  const inList = new Set(
    matched.filter((item) => !item.is_checked).map(sameItemKey),
  );
  const sorted = mergeSameItems(matched)
    .map((item, index) => ({
      // matchRank は上で確かめてある
      rank: matchRank(purchaseKey(item.name), wanted) ?? 0,
      index,
      at: item.last_checked_at ? Date.parse(item.last_checked_at) : 0,
      candidate: {
        item,
        groupName:
          item.group_id === null
            ? null
            : (groupNames.get(item.group_id) ?? null),
        added: inList.has(sameItemKey(item)),
      },
    }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(a.candidate.added) - Number(b.candidate.added) ||
        b.at - a.at ||
        a.index - b.index,
    );
  return gatherSame(sorted, ({ rank, candidate }) =>
    JSON.stringify([rank, candidate.added, purchaseKey(candidate.item.name)]),
  )
    .slice(0, PURCHASE_SUGGESTIONS_MAX)
    .map(({ candidate }) => candidate);
}

// 追加欄に出す1行。前回のチェックは「今日」「n日前」の文字にして渡す（lastChecked）
export type PurchaseSuggestion = {
  id: number;
  name: string;
  // D-284：同じ名前の項目を見分けるためのメモ
  memo: string | null;
  groupName: string | null;
  lastChecked: string | null;
  added: boolean;
};
