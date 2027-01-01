import { arrayMove } from "@dnd-kit/sortable";
import { UNGROUPED_NAME } from "./pasteText";

// 登録する前に画面の中で直す一覧の形と、その直し方。まとめて追加のプレビュー（SC-07-26）と、写真の読み取りの
// 確認画面（SC-22-7）で共有する。項目・グループに何を持たせるか（メモ・選んだかなど）は、使う側で決める。
// D-165（利用者が案から選んだ）：SC-07 と同じ形で持つ。グループが上、グループに入れない項目は下にまとめる
// （追加した後の SC-07 と同じ並び）。どのグループに入っているかで所属を決めるので、長押しで動かす操作が使える。

export type PreviewItem = {
  // 行を見分ける番号（1から。dnd-kit は 0 の ID をうまく扱えない）。並べ替えの ID にも使う
  id: number;
  name: string;
};

export type PreviewGroup<Item extends PreviewItem> = {
  // 項目の番号と重ならない番号（「グループにする」で作ったときは、その項目の番号を引き継ぐ）
  id: number;
  name: string;
  items: Item[];
};

export type PreviewDraft<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
> = {
  groups: Group[];
  // グループに入れない項目（SC-07 の未分類と同じく、いちばん下）
  ungrouped: Item[];
};

export function allItems<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(draft: PreviewDraft<Item, Group>): Item[] {
  return [...draft.groups.flatMap((group) => group.items), ...draft.ungrouped];
}

/** 項目が入っているグループの番号（未分類は null）。見つからなければ undefined */
export function groupOfItem<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(draft: PreviewDraft<Item, Group>, itemId: number): number | null | undefined {
  if (draft.ungrouped.some((item) => item.id === itemId)) return null;
  return draft.groups.find((group) =>
    group.items.some((item) => item.id === itemId),
  )?.id;
}

export function removeItem<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(draft: PreviewDraft<Item, Group>, itemId: number): PreviewDraft<Item, Group> {
  return {
    groups: draft.groups.map((group) =>
      group.items.some((item) => item.id === itemId)
        ? { ...group, items: group.items.filter((item) => item.id !== itemId) }
        : group,
    ),
    ungrouped: draft.ungrouped.filter((item) => item.id !== itemId),
  };
}

/** すべての項目を change で作り直す（変えない項目は、そのまま返せばよい） */
export function mapItems<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  change: (item: Item) => Item,
): PreviewDraft<Item, Group> {
  return {
    groups: draft.groups.map((group) => ({
      ...group,
      items: group.items.map(change),
    })),
    ungrouped: draft.ungrouped.map(change),
  };
}

/** 名前は入力欄が確かめてから渡す（空・「未分類」・ほかのグループと同じ名前にはしない、V-14） */
export function updateGroup<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  groupId: number,
  change: (group: Group) => Group,
): PreviewDraft<Item, Group> {
  return {
    ...draft,
    groups: draft.groups.map((group) =>
      group.id === groupId ? change(group) : group,
    ),
  };
}

/**
 * 「グループにする」。D-167（利用者が案から選んだ）：SC-07（D-166）と同じく、その項目の名前で空のグループを作り、
 * 項目は見出しに変わる。ほかの項目は動かさない（中へは長押しで入れる。今までは下に続く項目も中に入れていた）。
 * グループの中から作ったらそのグループのすぐ下、未分類から作ったらグループの最後（未分類のすぐ上）に置く。
 * 「未分類」・ほかのグループと同じ名前では作れない（V-14）ので、呼ぶ側で validateGroupName で確かめる。
 * toGroup は、項目から空のグループを作る（番号と名前は項目のものを引き継ぐ）
 */
export function makeGroup<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  itemId: number,
  toGroup: (item: Item) => Group,
): PreviewDraft<Item, Group> {
  const from = groupOfItem(draft, itemId);
  const item = allItems(draft).find((candidate) => candidate.id === itemId);
  if (from === undefined || !item) return draft;
  if (
    item.name === UNGROUPED_NAME ||
    draft.groups.some((group) => group.name === item.name)
  )
    return draft;
  const created = toGroup(item);
  const rest = removeItem(draft, itemId);
  if (from === null) return { ...rest, groups: [...rest.groups, created] };
  return {
    ...rest,
    groups: rest.groups.flatMap((group) =>
      group.id === from ? [group, created] : [group],
    ),
  };
}

/**
 * 見出しをやめる。toItem があれば見出しを項目にし、中の項目と一緒に未分類の最後へ移す（見出しの項目が先）。
 * null なら中の項目ごと削除する（D-164・D-165・D-168）
 */
export function dropGroup<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  groupId: number,
  toItem: ((group: Group) => Item) | null,
): PreviewDraft<Item, Group> {
  const group = draft.groups.find((candidate) => candidate.id === groupId);
  if (!group) return draft;
  return {
    groups: draft.groups.filter((candidate) => candidate.id !== groupId),
    ungrouped: toItem
      ? [...draft.ungrouped, toItem(group), ...group.items]
      : draft.ungrouped,
  };
}

/** 項目を、指定したグループ（null は未分類）の index の位置へ動かす */
export function moveItem<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  itemId: number,
  to: number | null,
  index: number,
): PreviewDraft<Item, Group> {
  const item = allItems(draft).find((candidate) => candidate.id === itemId);
  return item ? insertItem(removeItem(draft, itemId), item, to, index) : draft;
}

/** 項目を、指定したグループ（null は未分類）の index の位置へ入れる。index を省くと最後 */
export function insertItem<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  item: Item,
  to: number | null,
  index = Infinity,
): PreviewDraft<Item, Group> {
  const insert = (items: Item[]) => {
    const at = Math.max(0, Math.min(index, items.length));
    return [...items.slice(0, at), item, ...items.slice(at)];
  };
  if (to === null) return { ...draft, ungrouped: insert(draft.ungrouped) };
  return updateGroup(draft, to, (group) => ({
    ...group,
    items: insert(group.items),
  }));
}

/** 同じ所（グループか未分類）の中で、項目を相手の項目の位置へ動かす */
export function reorderItem<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  itemId: number,
  overId: number,
): PreviewDraft<Item, Group> {
  const reorder = (items: Item[]) => {
    const from = items.findIndex((item) => item.id === itemId);
    const to = items.findIndex((item) => item.id === overId);
    return from < 0 || to < 0 ? items : arrayMove(items, from, to);
  };
  return {
    groups: draft.groups.map((group) => ({
      ...group,
      items: reorder(group.items),
    })),
    ungrouped: reorder(draft.ungrouped),
  };
}

/** グループを、中の項目ごと相手のグループの位置へ動かす */
export function moveGroup<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>(
  draft: PreviewDraft<Item, Group>,
  groupId: number,
  overId: number,
): PreviewDraft<Item, Group> {
  const from = draft.groups.findIndex((group) => group.id === groupId);
  const to = draft.groups.findIndex((group) => group.id === overId);
  if (from < 0 || to < 0 || from === to) return draft;
  return { ...draft, groups: arrayMove(draft.groups, from, to) };
}
