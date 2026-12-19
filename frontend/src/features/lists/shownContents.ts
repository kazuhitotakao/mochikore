/**
 * D-250：非表示の項目・グループを除いた、画面に見えている分。非表示のグループの中の項目も除く。
 * SC-07 の一覧、自分のリスト一覧（SC-05）の未チェックの数（API-05 と同じ）、長押しのプレビューで使う
 */
export function shownContents<
  Group extends { id: number; is_hidden: boolean },
  Item extends { group_id: number | null; is_hidden: boolean },
>(groups: readonly Group[], items: readonly Item[]) {
  const hiddenGroupIds = new Set(
    groups.filter((group) => group.is_hidden).map((group) => group.id),
  );
  return {
    groups: groups.filter((group) => !group.is_hidden),
    items: items.filter(
      (item) =>
        !item.is_hidden &&
        (item.group_id === null || !hiddenGroupIds.has(item.group_id)),
    ),
  };
}
