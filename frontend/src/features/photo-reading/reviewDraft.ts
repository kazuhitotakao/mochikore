import {
  allItems,
  insertItem,
  mapItems,
  type PreviewDraft,
  type PreviewGroup,
  type PreviewItem,
} from "@/features/lists/previewDraft";
import type { PhotoReading, PhotoReadingItem } from "@/types/api";
import {
  isDuplicate,
  isMarkChanged,
  marksOf,
  type Marks,
  type ReviewPlan,
  type TargetList,
} from "./reviewMarks";

// 写真の読み取りの確認画面（SC-22-5〜10）が持つ中身。並びの形と直し方は、まとめて追加のプレビュー（SC-07-26）と
// 共有する（previewDraft）。登録するまでは、この画面の中だけの変更（D-306）

export type ReviewItem = PreviewItem & {
  memo: string | null;
  // 登録する項目として選んでいるか
  selected: boolean;
};

export type ReviewGroup = PreviewGroup<ReviewItem>;

export type ReviewDraft = PreviewDraft<ReviewItem, ReviewGroup>;

/** まとめて選ぶボタン（SC-22-7）を押したときにすること */
export type BulkAction = "select-all" | "select-unique" | "clear";

const EMPTY_DRAFT: ReviewDraft = { groups: [], ungrouped: [] };

/**
 * 読み取った内容を確認画面の形にする。重複の行は外し、ほかは選んだ状態で始める（SC-22-8）。
 * list は追加する先のリスト。新しいリストを作るときは null
 */
export function draftFromReading(
  reading: Pick<PhotoReading, "items" | "groups">,
  list: TargetList | null,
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
  return resetChanged(EMPTY_DRAFT, draft, list);
}

/** 中身（項目・グループの名前とメモ・並び・選んだかどうか）が同じか。「くわしく読む」で消える変更があるかに使う（D-311） */
export function isSameDraft(a: ReviewDraft, b: ReviewDraft): boolean {
  return contentOf(a) === contentOf(b);
}

function contentOf({ groups, ungrouped }: ReviewDraft): string {
  const rows = (items: readonly ReviewItem[]) =>
    items.map(({ id, name, memo, selected }) => [id, name, memo, selected]);
  return JSON.stringify([
    groups.map(({ id, name, items }) => [id, name, rows(items)]),
    rows(ungrouped),
  ]);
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

/**
 * SC-22-8：項目を直した・足した・消した後に、印が変わった行（新しい行も）を、その印の始めの状態に戻す。
 * 重複の行は外し、ほかは選ぶ。写真の中の同じ項目の数が変わっただけの行は、選んだかどうかを変えない。
 * 並べ替えとグループの移動では呼ばない（選んだかどうかを変えないため）
 */
export function resetChanged(
  before: ReviewDraft,
  after: ReviewDraft,
  list: TargetList | null,
): ReviewDraft {
  return resetRows(before, marksOf(before, list), after, marksOf(after, list));
}

/** SC-22-8：確かめている間に、ほかのメンバーの変更が届いた。印が変わった行を、その印の始めの状態に戻す */
export function resetForList(
  draft: ReviewDraft,
  before: TargetList | null,
  after: TargetList | null,
): ReviewDraft {
  return resetRows(draft, marksOf(draft, before), draft, marksOf(draft, after));
}

function resetRows(
  before: ReviewDraft,
  was: Marks,
  after: ReviewDraft,
  now: Marks,
): ReviewDraft {
  const known = new Set(allItems(before).map((item) => item.id));
  return mapItems(after, (item) =>
    known.has(item.id) && !isMarkChanged(was.get(item.id), now.get(item.id))
      ? item
      : { ...item, selected: !isDuplicate(now, item.id) },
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
  marks: Marks,
): "all" | "some" | "none" | null {
  const unique = items.filter((item) => !isDuplicate(marks, item.id));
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
  marks: Marks,
): ReviewDraft {
  const group = draft.groups.find((candidate) => candidate.id === groupId);
  if (!group) return draft;
  const clears = selectionOf(group.items, marks) === "all";
  const ids = new Set(group.items.map((item) => item.id));
  return mapItems(draft, (item) =>
    ids.has(item.id) ? selectTogether(item, clears, marks) : item,
  );
}

/** まとめて選ぶボタンの働き。押しても変わらないときは null（ボタンを出さない、SC-22-7） */
export function bulkActionOf(
  draft: ReviewDraft,
  marks: Marks,
): BulkAction | null {
  const items = allItems(draft);
  const allUnique = items.every(
    (item) => item.selected || isDuplicate(marks, item.id),
  );
  if (allUnique) return items.some((item) => item.selected) ? "clear" : null;
  return items.some((item) => isDuplicate(marks, item.id))
    ? "select-unique"
    : "select-all";
}

export function applyBulkAction(
  draft: ReviewDraft,
  action: BulkAction,
  marks: Marks,
): ReviewDraft {
  return mapItems(draft, (item) =>
    selectTogether(item, action === "clear", marks),
  );
}

function selectTogether(
  item: ReviewItem,
  clears: boolean,
  marks: Marks,
): ReviewItem {
  if (clears) return { ...item, selected: false };
  return isDuplicate(marks, item.id) ? item : { ...item, selected: true };
}

/**
 * 登録する新しい項目（API-100・101）。選んだ項目だけを、選んだ順番に関係なく一覧の並びのとおりに送り、
 * 選んだ項目のないグループは作らない（SC-22-10、D-307）。今ある項目を使う行（reuses）は、別に送るので入れない
 */
export function toPayload(
  draft: ReviewDraft,
  { reuses }: ReviewPlan,
): {
  items: PhotoReadingItem[];
  groups: { name: string; items: PhotoReadingItem[] }[];
} {
  const chosen = (items: readonly ReviewItem[]): PhotoReadingItem[] =>
    items
      .filter((item) => item.selected && !reuses.has(item.id))
      .map(({ name, memo }) => ({ name, memo }));
  return {
    items: chosen(draft.ungrouped),
    groups: draft.groups
      .map(({ name, items }) => ({ name, items: chosen(items) }))
      .filter((group) => group.items.length > 0),
  };
}
