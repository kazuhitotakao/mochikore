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

/**
 * D-285：くり返し使うリスト（D-286）の「いつもの」・「最近買ったもの」・買い足し候補・追加欄の候補に出す分。
 * 項目だけを非表示にしたものは入れ（選ぶと、非表示を解除して今日のリストへ戻す）、非表示のグループとその中の項目は除く
 * （グループを勝手に見せない）。一覧に見えている分（shownContents）とは別
 */
export function reusableContents<
  Group extends { id: number; is_hidden: boolean },
  Item extends { group_id: number | null },
>(groups: readonly Group[], items: readonly Item[]) {
  const hiddenGroupIds = new Set(
    groups.filter((group) => group.is_hidden).map((group) => group.id),
  );
  return {
    groups: groups.filter((group) => !group.is_hidden),
    items: items.filter(
      (item) => item.group_id === null || !hiddenGroupIds.has(item.group_id),
    ),
  };
}

/**
 * D-285：今日のリストにある項目か（見えていて、チェックが外れている）。チェック済みの項目と、非表示にした項目は、
 * 今日のリストにないので「いつもの」などから戻せる。非表示のグループの中の項目は、渡す前に除く（reusableContents）
 */
export function isOnList(item: {
  is_checked: boolean;
  is_hidden: boolean;
}): boolean {
  return !item.is_checked && !item.is_hidden;
}
