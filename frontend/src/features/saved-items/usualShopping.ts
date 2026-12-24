import type { PackingListGroup, PackingListItem } from "@/types/api";

// D-270：「いつもの」のタブを出すカテゴリー。カテゴリーは11種類で固定（D-267）で、
// id は登録の順で決まり環境ごとに同じとは限らないので、名前で見分ける
export const SHOPPING_CATEGORY_NAME = "買い物";

export type UsualSection = {
  key: string;
  // 未分類は見出しを出さない（SC-07-6 と同じ）
  name: string | null;
  items: PackingListItem[];
};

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
