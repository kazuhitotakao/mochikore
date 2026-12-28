import type { ReopenedGroup } from "@/types/api";

/**
 * D-250：隠した項目・グループを除いた、画面に見えている分。隠したグループの中の項目も除く。
 * SC-07 の一覧、自分のリスト一覧（SC-05）の未チェックの数（API-05 と同じ）、長押しのプレビューで使う。
 * closingGroupIds は、追加の取り消しでグループごと隠し直している途中のグループ（D-293）。見えている項目がなくなったら、
 * 保存を待たずに見出しも隠す（見出しだけが一瞬残らないように。断られて項目が残れば、見出しもまた出る）
 */
export function shownContents<
  Group extends { id: number; is_hidden: boolean },
  Item extends { group_id: number | null; is_hidden: boolean },
>(
  groups: readonly Group[],
  items: readonly Item[],
  closingGroupIds: readonly number[] = [],
) {
  const hiddenGroupIds = hiddenIds(groups);
  const shownItems = items.filter(
    (item) =>
      !item.is_hidden &&
      (item.group_id === null || !hiddenGroupIds.has(item.group_id)),
  );
  return {
    groups: groups.filter(
      (group) =>
        !group.is_hidden &&
        (!closingGroupIds.includes(group.id) ||
          shownItems.some((item) => item.group_id === group.id)),
    ),
    items: shownItems,
  };
}

function hiddenIds(
  groups: readonly { id: number; is_hidden: boolean }[],
): Set<number> {
  return new Set(
    groups.filter((group) => group.is_hidden).map((group) => group.id),
  );
}

/**
 * D-285・D-293：「いつもの」・「最近買ったもの」・買い足し候補・追加欄の候補に渡す項目。隠した項目も、隠したグループの中の
 * 項目も入れる（選ぶと、再表示して今日のリストへ戻す）。隠したグループの中の項目は、項目そのものを隠していなくても
 * 一覧に見えていないので、is_hidden を true にそろえて渡す（isOnList・目に斜線の印・戻すときの unhide_item_ids が、
 * どちらの隠し方でも同じに働く）。一覧に見えている分（shownContents）とは別
 */
export function reusableItems<
  Item extends { group_id: number | null; is_hidden: boolean },
>(
  groups: readonly { id: number; is_hidden: boolean }[],
  items: readonly Item[],
): Item[] {
  const hiddenGroupIds = hiddenIds(groups);
  return items.map((item) =>
    item.group_id !== null && hiddenGroupIds.has(item.group_id)
      ? { ...item, is_hidden: true }
      : item,
  );
}

type GroupState = { id: number; is_hidden: boolean; is_checked: boolean };
type ItemState = { id: number; is_hidden: boolean };

/**
 * D-293：隠したグループの中の項目を戻した後のグループ。再表示し、空のときのチェックは外す（D-106）。
 * reopened は API-34 の応答（Laravel が見た、再表示する前の状態）
 */
export function withGroupsReopened<Group extends GroupState>(
  groups: readonly Group[],
  reopened: readonly ReopenedGroup[],
): Group[] {
  const ids = new Set(reopened.map((group) => group.id));
  return groups.map((group) =>
    ids.has(group.id)
      ? { ...group, is_hidden: false, is_checked: false }
      : group,
  );
}

/** D-293：再表示したグループの中の、選んでいない項目を個別に隠す */
export function withOthersHidden<Item extends ItemState>(
  items: readonly Item[],
  reopened: readonly ReopenedGroup[],
  reusedIds: readonly number[],
): Item[] {
  const ids = new Set(reopened.flatMap((group) => group.item_ids));
  for (const id of reusedIds) ids.delete(id);
  return items.map((item) =>
    ids.has(item.id) ? { ...item, is_hidden: true } : item,
  );
}

/** D-293：追加を取り消して、グループごと隠した状態へ戻す（withGroupsReopened の逆） */
export function withGroupHiddenAgain<Group extends GroupState>(
  groups: readonly Group[],
  reopened: ReopenedGroup,
): Group[] {
  return groups.map((group) =>
    group.id === reopened.id
      ? { ...group, is_hidden: true, is_checked: reopened.was_checked }
      : group,
  );
}

/** D-293：グループごと隠し直したので、もともと個別には隠していなかった項目の印を外す（withOthersHidden の逆） */
export function withOthersShown<Item extends ItemState>(
  items: readonly Item[],
  reopened: ReopenedGroup,
): Item[] {
  return items.map((item) =>
    reopened.item_ids.includes(item.id) ? { ...item, is_hidden: false } : item,
  );
}

/**
 * D-285：今日のリストにある項目か（見えていて、チェックが外れている）。チェック済みの項目と隠した項目は、
 * 今日のリストにないので「いつもの」などから戻せる。隠したグループの中の項目は、reusableItems を通してから渡す
 */
export function isOnList(item: {
  is_checked: boolean;
  is_hidden: boolean;
}): boolean {
  return !item.is_checked && !item.is_hidden;
}
