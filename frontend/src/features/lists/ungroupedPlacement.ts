import { arrayMove } from "@dnd-kit/sortable";

// D-295（利用者が案から選んだ）：未分類の項目は、グループの間・いちばん上にも置ける。
// 置き場所は「どのグループのすぐ上か」（above_group_id。null は全部のグループの下）で持ち、同じ場所の中は全体の順番で並べる。
// 並びを出す画面（SC-07・SC-20・SC-05-14・SC-11・SC-18・テキストでコピー）は、どれもここの listSections を使う

type Grouped = { readonly id: number };
type Placed = {
  readonly group_id: number | null;
  readonly above_group_id: number | null;
};
type Ordered = Placed & { readonly id: number; readonly sort_order: number };

/**
 * グループのID → その上に置いた未分類の項目を出す場所。出していないグループ（隠した・全部チェック済みで隠れた）の上の項目は、
 * 次に見えるグループの上（なければ null＝いちばん下）に出す。all・shown とも表示順
 */
export function shownAnchors(
  all: readonly Grouped[],
  shown: readonly Grouped[],
): Map<number, number | null> {
  const shownIds = new Set(shown.map((group) => group.id));
  const anchors = new Map<number, number | null>();
  let next: number | null = null;
  for (const group of [...all].reverse()) {
    if (shownIds.has(group.id)) next = group.id;
    anchors.set(group.id, next);
  }
  return anchors;
}

/** 出しているグループだけで並べられるよう、未分類の置き場所を shownAnchors に直す（保存する値には使わない） */
export function withShownPlaces<Item extends Placed>(
  all: readonly Grouped[],
  shown: readonly Grouped[],
  items: readonly Item[],
): Item[] {
  const anchors = shownAnchors(all, shown);
  return items.map((item) => {
    if (item.above_group_id === null) return item;
    const anchor = anchors.get(item.above_group_id) ?? null;
    return anchor === item.above_group_id
      ? item
      : { ...item, above_group_id: anchor };
  });
}

export type ListSection<Group, Item> = {
  key: string;
  // 未分類は null
  group: Group | null;
  items: Item[];
};

/**
 * 画面の上から下への順の区切り：グループごとに「その上に置いた未分類の項目」「グループの中の項目」、最後にいちばん下の未分類。
 * 項目のない未分類は入れない。グループは空でも入れる（出すかは呼ぶ側が決める）。
 * items は全体の順番で、置き場所は出しているグループにそろえたもの（withShownPlaces）
 */
export function listSections<Group extends Grouped, Item extends Placed>(
  groups: readonly Group[],
  items: readonly Item[],
): ListSection<Group, Item>[] {
  const groupIds = new Set(groups.map((group) => group.id));
  const ungrouped = items.filter(
    (item) => item.group_id === null || !groupIds.has(item.group_id),
  );
  const sections: ListSection<Group, Item>[] = groups.flatMap((group) => [
    {
      key: `above-${group.id}`,
      group: null,
      items: ungrouped.filter((item) => item.above_group_id === group.id),
    },
    {
      key: `group-${group.id}`,
      group,
      items: items.filter((item) => item.group_id === group.id),
    },
  ]);
  sections.push({
    key: "ungrouped",
    group: null,
    items: ungrouped.filter(
      (item) =>
        item.above_group_id === null || !groupIds.has(item.above_group_id),
    ),
  });
  return sections.filter(
    (section) => section.group !== null || section.items.length > 0,
  );
}

/**
 * 未分類の項目の順番を、画面の上から下への順にそろえる（番号の集まりは変えず、未分類の中で入れ替える）。Laravel の
 * UngroupedPlacementService::arrange と同じ。間のグループが消えた・隠れたときも、項目の順が入れ替わらない
 */
export function arrangeUngrouped<Item extends Ordered>(
  groups: readonly Grouped[],
  items: Item[],
): Item[] {
  if (items.every((item) => item.above_group_id === null)) return items;

  const positions = new Map(groups.map((group, index) => [group.id, index]));
  const positionOf = (item: Item) =>
    (item.above_group_id === null
      ? undefined
      : positions.get(item.above_group_id)) ?? groups.length;
  const ungrouped = items.filter((item) => item.group_id === null);
  const arranged = [...ungrouped].sort((a, b) => positionOf(a) - positionOf(b));
  if (arranged.every((item, index) => item === ungrouped[index])) return items;

  let next = 0;
  return items.map((item) =>
    item.group_id === null
      ? { ...arranged[next++], sort_order: item.sort_order }
      : item,
  );
}

/**
 * グループを消した後の項目。上に置いた項目は、残る次のグループの上（なければいちばん下）へ付け替え、同じ所に残す。
 * groups は消す前の全部のグループ（表示順）
 */
export function withGroupsReleased<Item extends Placed>(
  groups: readonly Grouped[],
  items: readonly Item[],
  removedIds: ReadonlySet<number>,
): Item[] {
  return withShownPlaces(
    groups,
    groups.filter((group) => !removedIds.has(group.id)),
    items,
  );
}

/**
 * 項目をグループにした後の項目（API-75）。グループの間・上の項目なら、新しいグループは below のすぐ上に入る。
 * 同じ場所で前にあった項目は新しいグループの上に残し、後ろの項目は新しいグループの下（below の上）のままにする
 */
export function withItemTurnedIntoGroup<Item extends Ordered>(
  items: readonly Item[],
  converted: { id: number; above_group_id: number | null },
  newGroupId: number,
): Item[] {
  const at = items.findIndex((item) => item.id === converted.id);
  return items.flatMap((item, index) => {
    if (index === at) return [];
    return converted.above_group_id !== null &&
      item.above_group_id === converted.above_group_id &&
      index < at
      ? [{ ...item, above_group_id: newGroupId }]
      : [item];
  });
}

/** 見出しを動かすときに並ぶ区切り。グループと、その上に見えている未分類の項目のまとまり（above） */
export type SortBlock = { above: boolean; groupId: number };

/**
 * 見出しを動かして置いた後の、全部のグループの順・全部の項目と、置き場所の変わった項目（API-36 の placements）。
 * 未分類のまとまりはその場に残り、見出しだけがその前後へ動く。blocks は画面に出ている区切りの並び。
 * 出していないグループの位置は保つ（D-101・D-250）。見えていない項目（チェック済み・隠した項目）だけの置き場所は、
 * すぐ下のグループと一緒に動く（そのグループを動かしたときは、その場に残る）
 */
export function moveGroupBlock<Group extends Grouped, Item extends Ordered>(
  allGroups: readonly Group[],
  allItems: Item[],
  blocks: readonly SortBlock[],
  from: number,
  to: number,
): { groups: Group[]; items: Item[]; moved: Item[] } {
  const groupsOf = (list: readonly SortBlock[]) =>
    list.filter((block) => !block.above).map((block) => block.groupId);
  const byId = new Map(allGroups.map((group) => [group.id, group]));
  const shownBefore = groupsOf(blocks);
  const placed = arrayMove([...blocks], from, to);
  const shownAfter = groupsOf(placed);

  // 出しているグループの位置だけを入れ替える
  const shownIds = new Set(shownBefore);
  let next = 0;
  const groups = allGroups.map((group) =>
    shownIds.has(group.id) ? (byId.get(shownAfter[next++]) ?? group) : group,
  );

  // 前に出していた場所（すぐ下のグループ）→ これから出す場所
  const targets = new Map<number, number | null>();
  const nextGroupIn = (list: readonly SortBlock[], index: number) =>
    list.slice(index + 1).find((block) => !block.above)?.groupId ?? null;
  const movedGroupId = blocks[from].groupId;
  for (const groupId of shownBefore) {
    const block = placed.findIndex(
      (candidate) => candidate.above && candidate.groupId === groupId,
    );
    if (block >= 0) {
      targets.set(groupId, nextGroupIn(placed, block));
    } else if (groupId === movedGroupId) {
      targets.set(groupId, nextGroupIn(blocks, from));
    } else {
      targets.set(groupId, groupId);
    }
  }

  const before = shownAnchors(
    allGroups,
    allGroups.filter((group) => shownIds.has(group.id)),
  );
  const after = shownAnchors(
    groups,
    groups.filter((group) => shownIds.has(group.id)),
  );
  const moved: Item[] = [];
  const items = allItems.map((item) => {
    if (item.above_group_id === null) return item;
    const shownAt = before.get(item.above_group_id) ?? null;
    const target = shownAt === null ? null : (targets.get(shownAt) ?? null);
    if ((after.get(item.above_group_id) ?? null) === target) return item;
    const changed = { ...item, above_group_id: target };
    moved.push(changed);
    return changed;
  });
  return { groups, items: arrangeUngrouped(groups, items), moved };
}
