import {
  allItems,
  insertItem,
  mapItems,
  type PreviewDraft,
  type PreviewGroup,
  type PreviewItem,
} from "@/features/lists/previewDraft";
import { sameItemKey } from "@/features/lists/sameItems";
import type { PhotoReading, PhotoReadingItem } from "@/types/api";

// 写真の読み取りの確認画面（SC-22-5〜10）が持つ中身。並びの形と直し方は、まとめて追加のプレビュー（SC-07-26）と
// 共有する（previewDraft）。登録するまでは、この画面の中だけの変更（D-306）

export type ReviewItem = PreviewItem & {
  memo: string | null;
  // 登録する項目として選んでいるか
  selected: boolean;
};

export type ReviewGroup = PreviewGroup<ReviewItem>;

export type ReviewDraft = PreviewDraft<ReviewItem, ReviewGroup>;

/** SC-22-8：写真の中の、同じ項目の2つ目からの行の番号と、同じ項目の数。ここにない行は重複ではない */
export type Duplicates = ReadonlyMap<number, number>;

/** まとめて選ぶボタン（SC-22-7）を押したときにすること */
export type BulkAction = "select-all" | "select-unique" | "clear";

const EMPTY_DRAFT: ReviewDraft = { groups: [], ungrouped: [] };

/** 読み取った内容を確認画面の形にする。重複の行は外し、ほかは選んだ状態で始める（SC-22-8） */
export function draftFromReading(
  reading: Pick<PhotoReading, "items" | "groups">,
): ReviewDraft {
  let id = 0;
  const toItem = ({ name, memo }: PhotoReadingItem): ReviewItem => ({
    id: (id += 1),
    name,
    memo,
    selected: true,
  });
  const draft: ReviewDraft = {
    groups: reading.groups.map(({ name, items }) => ({
      id: (id += 1),
      name,
      items: items.map(toItem),
    })),
    ungrouped: reading.items.map(toItem),
  };
  return resetChanged(EMPTY_DRAFT, draft);
}

/** 使っていない、次の番号。項目とグループで重ならないようにする */
export function nextId(draft: ReviewDraft): number {
  return (
    Math.max(
      0,
      ...draft.groups.map((group) => group.id),
      ...allItems(draft).map((item) => item.id),
    ) + 1
  );
}

/** 手で足した項目を、グループ（null は未分類）の最後に置く（SC-22-9） */
export function addItem(
  draft: ReviewDraft,
  groupId: number | null,
  { name, memo }: PhotoReadingItem,
): ReviewDraft {
  return insertItem(
    draft,
    { id: nextId(draft), name, memo, selected: true },
    groupId,
  );
}

/** 「グループにする」で、項目から作る空のグループ（メモは残さない。SC-07 と同じ、D-166） */
export function groupFromItem({ id, name }: ReviewItem): ReviewGroup {
  return { id, name, items: [] };
}

/** 「項目にする」で、見出しから作る項目 */
export function itemFromGroup({ id, name }: ReviewGroup): ReviewItem {
  return { id, name, memo: null, selected: true };
}

/** 同じ項目の見分け方は、買い物などと同じ（グループ・名前・メモが同じ。全角と半角などは区別しない、D-284・D-307） */
export function findDuplicates(draft: ReviewDraft): Duplicates {
  const rows = new Map<string, number[]>();
  const collect = (groupId: number | null, items: readonly ReviewItem[]) => {
    for (const { id, name, memo } of items) {
      const key = sameItemKey({ group_id: groupId, name, memo });
      const same = rows.get(key);
      if (same) same.push(id);
      else rows.set(key, [id]);
    }
  };
  for (const group of draft.groups) collect(group.id, group.items);
  collect(null, draft.ungrouped);
  return new Map(
    [...rows.values()].flatMap((ids) =>
      ids.slice(1).map((id): [number, number] => [id, ids.length]),
    ),
  );
}

/**
 * SC-22-8：項目を直した・足した・消した後に、重複かどうかが変わった行（新しい行も）を、始めの状態に戻す。
 * 重複になった行は外し、重複でなくなった行は選ぶ。同じ項目の数が変わっただけの行は、選んだかどうかを変えない。
 * 並べ替えとグループの移動では呼ばない（選んだかどうかを変えないため）
 */
export function resetChanged(
  before: ReviewDraft,
  after: ReviewDraft,
): ReviewDraft {
  const known = new Set(allItems(before).map((item) => item.id));
  const was = findDuplicates(before);
  const now = findDuplicates(after);
  return mapItems(after, (item) =>
    known.has(item.id) && was.has(item.id) === now.has(item.id)
      ? item
      : { ...item, selected: !now.has(item.id) },
  );
}

/** 行の丸：1件だけ選ぶ・外す（重複の行も選べる） */
export function toggleItem(draft: ReviewDraft, itemId: number): ReviewDraft {
  return mapItems(draft, (item) =>
    item.id === itemId ? { ...item, selected: !item.selected } : item,
  );
}

/**
 * 項目の並びの選び方。all は重複でない行を全部、some は一部だけ（手で選んだ重複だけのときも）選んでいる。
 * 重複でない行がなければ null（グループの見出しに丸を出さない、SC-22-7）
 */
export function selectionOf(
  items: readonly ReviewItem[],
  duplicates: Duplicates,
): "all" | "some" | "none" | null {
  const unique = items.filter((item) => !duplicates.has(item.id));
  if (unique.length === 0) return null;
  if (unique.every((item) => item.selected)) return "all";
  return items.some((item) => item.selected) ? "some" : "none";
}

/**
 * グループの丸：重複でない行を全部選んでいれば全部外し、そうでなければ重複でない行を全部選ぶ。
 * 選ぶときは、重複の行は選ばず、手で選んだ重複も外さない（D-307）
 */
export function toggleGroup(
  draft: ReviewDraft,
  groupId: number,
  duplicates: Duplicates,
): ReviewDraft {
  const group = draft.groups.find((candidate) => candidate.id === groupId);
  if (!group) return draft;
  const clears = selectionOf(group.items, duplicates) === "all";
  const ids = new Set(group.items.map((item) => item.id));
  return mapItems(draft, (item) =>
    ids.has(item.id) ? selectTogether(item, clears, duplicates) : item,
  );
}

/** まとめて選ぶボタンの働き。押しても変わらないときは null（ボタンを出さない、SC-22-7） */
export function bulkActionOf(
  draft: ReviewDraft,
  duplicates: Duplicates,
): BulkAction | null {
  const items = allItems(draft);
  const allUnique = items.every(
    (item) => item.selected || duplicates.has(item.id),
  );
  if (allUnique) return items.some((item) => item.selected) ? "clear" : null;
  return duplicates.size > 0 ? "select-unique" : "select-all";
}

export function applyBulkAction(
  draft: ReviewDraft,
  action: BulkAction,
  duplicates: Duplicates,
): ReviewDraft {
  return mapItems(draft, (item) =>
    selectTogether(item, action === "clear", duplicates),
  );
}

function selectTogether(
  item: ReviewItem,
  clears: boolean,
  duplicates: Duplicates,
): ReviewItem {
  if (clears) return { ...item, selected: false };
  return duplicates.has(item.id) ? item : { ...item, selected: true };
}

/**
 * 登録する中身（API-100）。選んだ項目だけを、選んだ順番に関係なく一覧の並びのとおりに送り、
 * 選んだ項目のないグループは作らない（SC-22-10、D-307）
 */
export function toPayload(draft: ReviewDraft): {
  items: PhotoReadingItem[];
  groups: { name: string; items: PhotoReadingItem[] }[];
} {
  const chosen = (items: readonly ReviewItem[]): PhotoReadingItem[] =>
    items
      .filter((item) => item.selected)
      .map(({ name, memo }) => ({ name, memo }));
  return {
    items: chosen(draft.ungrouped),
    groups: draft.groups
      .map(({ name, items }) => ({ name, items: chosen(items) }))
      .filter((group) => group.items.length > 0),
  };
}
