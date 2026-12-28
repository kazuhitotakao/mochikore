import { arrayMove } from "@dnd-kit/sortable";
import type { PackingListItem } from "@/types/api";

// 表示中のものが占める位置だけを入れ替え、隠れているものの位置は動かさずに全体を返す
function reorderWithinVisible<T extends { id: number }>(
  all: T[],
  visible: T[],
  activeId: number,
  overId: number,
): T[] {
  const movedVisible = arrayMove(
    visible,
    visible.findIndex((entry) => entry.id === activeId),
    visible.findIndex((entry) => entry.id === overId),
  );
  const visibleIds = new Set(visible.map((entry) => entry.id));

  let next = 0;
  return all.map((entry) =>
    visibleIds.has(entry.id) ? movedVisible[next++] : entry,
  );
}

/**
 * D-95：表示中の持ち物だけを並べ替え、全体の順番を返す。
 * 表示中の持ち物が占める位置だけを入れ替え、隠れている持ち物（チェック済み）の位置は動かさない。
 * API-19 は全有効IDが必要なので、隠れている持ち物も含めた全体を返す（番号は1から振り直す）。
 *
 * 例：全体が A（未チェック）・B（チェック済み）・C（未チェック）で B を隠しているとき、
 * C を A より上へ動かすと、全体は C・B・A になる。
 */
export function reorderVisibleItems(
  all: PackingListItem[],
  visible: PackingListItem[],
  activeId: number,
  overId: number,
): PackingListItem[] {
  return reorderWithinVisible(all, visible, activeId, overId).map(
    (item, index) => ({ ...item, sort_order: index + 1 }),
  );
}

// 項目の置き場所。グループの中（groupId）か、未分類のどこか（D-295。aboveGroupId はどのグループのすぐ上か、null はいちばん下）
export type ItemPlace = { groupId: number | null; aboveGroupId: number | null };

/**
 * D-98・D-295：持ち物を別のグループ・未分類の別の場所へ動かしたときの全体の順番と置き場所を返す。
 * 動かした持ち物を外して、目印の持ち物の前（before が true）か後ろに入れる。
 * 目印がないとき（中身が見えていないグループの見出しで離したとき）は、その場所の最後の持ち物の後ろへ、
 * その場所に持ち物がなければ元の位置のまま所属だけを変える。isInPlace は、その場所の持ち物か。
 * 隠れているチェック済みの位置はそのまま（D-95）。API-19 は全有効IDが必要なので全体を返す（番号は1から）。
 */
export function moveItemTo(
  all: PackingListItem[],
  activeId: number,
  place: ItemPlace,
  isInPlace: (item: PackingListItem) => boolean,
  anchor: { id: number; before: boolean } | null,
): PackingListItem[] {
  const activeIndex = all.findIndex((item) => item.id === activeId);
  if (activeIndex < 0) return all;

  const moved = {
    ...all[activeIndex],
    group_id: place.groupId,
    above_group_id: place.aboveGroupId,
  };
  const rest = all.filter((item) => item.id !== activeId);
  const anchorIndex = anchor
    ? rest.findIndex((item) => item.id === anchor.id)
    : -1;
  const lastInPlace = rest.findLastIndex(isInPlace);

  let index = activeIndex;
  if (anchor && anchorIndex >= 0) {
    index = anchor.before ? anchorIndex : anchorIndex + 1;
  } else if (lastInPlace >= 0) {
    index = lastInPlace + 1;
  }

  rest.splice(index, 0, moved);
  return rest.map((item, order) => ({ ...item, sort_order: order + 1 }));
}

/**
 * D-295：未分類に置いた項目の置き場所を、同じ場所に見えている隣の項目にそろえる。
 * 間のグループが隠れていると、1つの場所に見えていても置き場所の違う項目が並ぶため（そろえないと、置いた位置からずれる）
 */
export function withNeighborPlace(
  items: PackingListItem[],
  activeId: number,
  isInPlace: (item: PackingListItem) => boolean,
): PackingListItem[] {
  const index = items.findIndex((item) => item.id === activeId);
  const active = items[index];
  if (!active || active.group_id !== null) return items;
  const neighbor =
    items.slice(index + 1).find(isInPlace) ??
    items.slice(0, index).findLast(isInPlace);
  if (!neighbor || neighbor.above_group_id === active.above_group_id) {
    return items;
  }
  return items.map((item) =>
    item === active
      ? { ...item, above_group_id: neighbor.above_group_id }
      : item,
  );
}
