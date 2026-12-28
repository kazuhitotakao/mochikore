import type { PackingListItem } from "@/types/api";
import type { ItemPlace } from "./itemOrder";

export type ItemDragPreview = {
  itemId: number;
  place: ItemPlace;
  itemIds: number[];
};

// ドラッグ中は並びと所属だけを仮表示し、通信で更新された名前・チェックや追加・削除を失わない。
export function applyItemDragPreview(
  items: PackingListItem[],
  preview: ItemDragPreview | null,
): PackingListItem[] {
  if (!preview) return items;

  const remaining = new Map(items.map((item) => [item.id, item]));
  const ordered: PackingListItem[] = [];
  for (const id of preview.itemIds) {
    const item = remaining.get(id);
    if (!item) continue;
    ordered.push(
      id === preview.itemId
        ? {
            ...item,
            group_id: preview.place.groupId,
            above_group_id: preview.place.aboveGroupId,
          }
        : item,
    );
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}
