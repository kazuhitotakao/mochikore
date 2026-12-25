import type { PackingListGroup, PackingListItem } from "@/types/api";

// D-270：「いつもの」のタブを出すカテゴリー。カテゴリーは11種類で固定（D-267）で、
// id は登録の順で決まり環境ごとに同じとは限らないので、名前で見分ける
export const SHOPPING_CATEGORY_NAME = "買い物";

// D-273：「最近買ったもの」に出す件数と、「もっと見る（n件）」を押す前に出す件数
export const RECENT_PURCHASES_MAX = 20;
export const RECENT_PURCHASES_INITIAL = 5;

export type UsualSection = {
  key: string;
  // 未分類は見出しを出さない（SC-07-6 と同じ）
  name: string | null;
  items: PackingListItem[];
};

// 「いつもの」のタブに出すもの。定番（2回以上チェックした項目）と、その下の「最近買ったもの」（1回だけチェックした項目）
export type UsualShopping = {
  sections: UsualSection[];
  recent: PackingListItem[];
};

/**
 * D-273（利用者が案から選んだ）：「最近買ったもの」に並べる、1回だけチェックした項目（1つ前のチェックの日時がない）。
 * 前回のチェックが新しい順に20件まで。同じ日時ならリストの順のまま。2回目のチェックで1つ前の日時が入ると、
 * ここから外れて定番（usualSections）へ移る。渡す項目は usualSections と同じ（非表示を除く、D-250）
 */
export function recentPurchases(items: PackingListItem[]): PackingListItem[] {
  return items
    .flatMap((item) =>
      item.last_checked_at !== null && item.previous_checked_at === null
        ? [{ item, at: Date.parse(item.last_checked_at) }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_PURCHASES_MAX)
    .map(({ item }) => item);
}

/**
 * D-270（利用者の指示）：「いつもの」に並べる、2回以上チェックした項目（1つ前のチェックの日時がある＝チェックの履歴が2件以上）。
 * リストと同じ順（名前付きグループの順、その中は項目の順、未分類は最後）にする。SC-07 の displayOrder と同じく、
 * 画面が持つ配列の順をそのまま使う。渡すのは非表示を除いた項目・グループ（D-250。非表示のグループの中も除く）。
 * 今チェックが外れている項目（今日のリストにある）も、「追加済み」として出すので残す
 */
export function usualSections(
  groups: PackingListGroup[],
  items: PackingListItem[],
): UsualSection[] {
  const checkedBefore = items.filter(
    (item) =>
      item.last_checked_at !== null && item.previous_checked_at !== null,
  );
  const groupIds = new Set(groups.map((group) => group.id));
  const sections: UsualSection[] = groups.map((group) => ({
    key: `group-${group.id}`,
    name: group.name,
    items: checkedBefore.filter((item) => item.group_id === group.id),
  }));
  sections.push({
    key: "loose",
    name: null,
    items: checkedBefore.filter(
      (item) => item.group_id === null || !groupIds.has(item.group_id),
    ),
  });
  return sections.filter((section) => section.items.length > 0);
}

/** D-270・D-273：「いつもの」のタブに出す、定番と「最近買ったもの」 */
export function usualShopping(
  groups: PackingListGroup[],
  items: PackingListItem[],
): UsualShopping {
  return {
    sections: usualSections(groups, items),
    recent: recentPurchases(items),
  };
}
