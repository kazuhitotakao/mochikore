import { allItems } from "@/features/lists/previewDraft";
import {
  purchaseKey,
  sameItemKey,
  sameLabelKey,
} from "@/features/lists/sameItems";
import { isFailedCheck, savedCheckedAt } from "@/features/lists/savedChecks";
import { isOnList } from "@/features/lists/shownContents";
import type { PackingListGroup, PackingListItem } from "@/types/api";
import type { ReviewDraft, ReviewItem } from "./reviewDraft";

// 写真の読み取りの確認画面（SC-22-8）で、同じ項目の印と、選んだ行で今ある項目を使うかを決める（D-307）。
// どれも「確認画面の中身・リストの今の状態」だけから決め、選んだ順番は見ない。行に出す文と登録で送る中身は、
// どちらも同じ結果（planOf）から作り、画面に書いたとおりに登録されるようにする

/** 追加する先のリスト（SC-08 から開いたとき） */
export type TargetList = {
  id: number;
  title: string;
  // くり返し使うリストか（D-286）。オフなら、見えているチェック済みの項目は使わず、もう1件足す
  recurring: boolean;
  // 隠したグループも入れる
  groups: readonly Pick<PackingListGroup, "name" | "is_hidden">[];
  // 画面の上から下への順。隠したグループの中の項目も is_hidden を true にそろえて入れる（reusableItems を通す）
  items: readonly PackingListItem[];
};

// 登録する前の状態ごとの印。photo は写真の中だけの重複、same-name はメモだけが違う項目（重複にしない）。
// items は、リストにある同じ項目（名前とメモが同じ。グループは見ない）
type Mark =
  | { kind: "photo"; count: number }
  | { kind: "listed" | "checked" | "hidden"; items: PackingListItem[] }
  | { kind: "same-name" };

/** 行の番号と印。ここにない行は、印がない */
export type Marks = ReadonlyMap<number, Mark>;

/** 印と、選んだ行で使う今ある項目（行の番号と項目）。reuses にない選んだ行は、新しく足す */
export type ReviewPlan = {
  marks: Marks;
  reuses: ReadonlyMap<number, PackingListItem>;
};

export function planOf(
  draft: ReviewDraft,
  list: TargetList | null,
): ReviewPlan {
  return { marks: marksOf(draft, list), reuses: reusesOf(draft, list) };
}

/** SC-22-8：行の印。リストにもある行は、写真の中の重複よりリストの印を優先する。list は、新しいリストを作るときは null */
export function marksOf(draft: ReviewDraft, list: TargetList | null): Marks {
  const copies = findCopies(draft);
  const listed = new Map<string, PackingListItem[]>();
  const names = new Set<string>();
  for (const item of list?.items ?? []) {
    gather(listed, sameLabelKey(item), item);
    names.add(purchaseKey(item.name));
  }
  const marks = new Map<number, Mark>();
  for (const row of allItems(draft)) {
    const same = listed.get(sameLabelKey(row));
    const count = copies.get(row.id);
    if (same) marks.set(row.id, { kind: listedKind(same), items: same });
    else if (count !== undefined) marks.set(row.id, { kind: "photo", count });
    else if (names.has(purchaseKey(row.name))) {
      marks.set(row.id, { kind: "same-name" });
    }
  }
  return marks;
}

// 見えていて未チェック → 見えていてチェック済み → 隠した項目の順に見て、先に当たったもの
function listedKind(
  items: readonly PackingListItem[],
): "listed" | "checked" | "hidden" {
  if (items.some(isOnList)) return "listed";
  return items.some((item) => !item.is_hidden) ? "checked" : "hidden";
}

/**
 * 写真の中の、同じ項目の2つ目からの行の番号と、同じ項目の数。
 * 見分け方は買い物などと同じ（グループ・名前・メモが同じ。全角と半角などは区別しない、D-284・D-307）
 */
function findCopies(draft: ReviewDraft): Map<number, number> {
  const rows = new Map<string, number[]>();
  const collect = (groupId: number | null, items: readonly ReviewItem[]) => {
    for (const { id, name, memo } of items) {
      gather(rows, sameItemKey({ group_id: groupId, name, memo }), id);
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

function gather<Value>(
  into: Map<string, Value[]>,
  key: string,
  value: Value,
): void {
  const same = into.get(key);
  if (same) same.push(value);
  else into.set(key, [value]);
}

/** 外した状態で始め、まとめて選ぶ操作では選ばない行か（SC-22-7・SC-22-8） */
export function isDuplicate(marks: Marks, rowId: number): boolean {
  const mark = marks.get(rowId);
  return mark !== undefined && mark.kind !== "same-name";
}

/**
 * 印が変わったか。リストにある同じ項目の前回のチェックが新しくなったときも、変わったと見る
 * （確かめている間にほかのメンバーが買った項目を、選んだまま「チェックを外して追加」しないため、D-280）。
 * 自分のチェックの保存で、端末の時刻が保存できた日時に替わっただけなら同じ（savedCheckedAt）
 */
export function isMarkChanged(
  before: Mark | undefined,
  after: Mark | undefined,
): boolean {
  if (before?.kind !== after?.kind) return true;
  if (!before || !after || !("items" in before) || !("items" in after)) {
    return false;
  }
  const checkedAt = new Map(
    before.items.map((item) => [item.id, checkedTime(item)]),
  );
  return after.items.some(
    (item) =>
      checkedAt.has(item.id) && checkedAt.get(item.id) !== checkedTime(item),
  );
}

function checkedTime(item: PackingListItem): number {
  const at = savedCheckedAt(item.id, item.last_checked_at);
  return at === null ? 0 : Date.parse(at);
}

/**
 * D-307：選んだ行に、使える今ある項目を上の行から1つずつ当てる（1つの項目を使うのは1回だけ）。足りない行は新しく足す。
 * 使えるのは、見えていてチェック済みの項目（くり返し使うリストだけ）と、隠した項目（どのリストでも）。この順に使い、
 * 同じ状態なら最後にチェックしたもの、それも同じなら先に並ぶもの（並べ替えは同じ順のものの並びを変えない）
 */
function reusesOf(
  draft: ReviewDraft,
  list: TargetList | null,
): Map<number, PackingListItem> {
  const reuses = new Map<number, PackingListItem>();
  if (list === null) return reuses;
  const usable = new Map<string, PackingListItem[]>();
  for (const item of list.items) {
    if (item.is_hidden || (list.recurring && item.is_checked)) {
      gather(usable, sameLabelKey(item), item);
    }
  }
  for (const items of usable.values()) {
    items.sort(
      (a, b) =>
        Number(a.is_hidden) - Number(b.is_hidden) ||
        checkedTime(b) - checkedTime(a),
    );
  }
  for (const row of allItems(draft)) {
    if (!row.selected) continue;
    const item = usable.get(sameLabelKey(row))?.shift();
    if (item) reuses.set(row.id, item);
  }
  return reuses;
}

/**
 * SC-22-8：行の下の小さい字。リストにもある行は、選ぶと、登録でどうなるかの文に変わる（outcome が true）。
 * hidden は、名前の後ろに目に斜線の印を出すか
 */
export function noteOf(
  { id, selected }: ReviewItem,
  { marks, reuses }: ReviewPlan,
): { text: string; outcome: boolean; hidden: boolean } | null {
  const mark = marks.get(id);
  const before = (text: string, hidden = false) => ({
    text,
    outcome: false,
    hidden,
  });
  if (mark === undefined) return null;
  if (mark.kind === "photo") return before(`写真に${mark.count}つあります`);
  if (mark.kind === "same-name") return before("同じ名前の項目があります");
  if (!selected) {
    if (mark.kind === "listed") return before("リストにあります");
    return mark.kind === "checked"
      ? before("リストにあります（チェック済み）")
      : before("リストにあります（隠した項目）", true);
  }
  const reused = reuses.get(id);
  return {
    text: !reused
      ? "もう1件追加します"
      : reused.is_hidden
        ? "再表示して追加します"
        : "チェックを外して追加します",
    outcome: true,
    hidden: reused?.is_hidden ?? false,
  };
}

/**
 * SC-22-8：グループの見出しの下の小さい字。なければ空。折り返すときの切れ目で分けて返す
 * （文字の大きさ「大」・幅の狭いスマホでは1行に入らない）。
 * Laravel と同じく、名前の完全一致で今あるグループを探す（API-101）
 */
export function groupNoteOf(
  name: string,
  list: TargetList | null,
): readonly string[] {
  const same = list?.groups.find((group) => group.name === name);
  if (!same) return [];
  return same.is_hidden
    ? ["隠したグループを", "再表示して追加"]
    : ["今あるグループに追加"];
}

/**
 * 今ある項目を使う分の本文（API-101。API-34 と同じ形）。チェックの保存を待ってから呼ぶ（waitForItemSaves）。
 * D-280：画面が見ていた前回のチェックも添える（その後に買われていた項目は、Laravel が戻さない）。
 * 保存できなかったチェックは Laravel にない（画面でも外れている）ので、その項目は送らない
 */
export function reuseBody({ reuses }: ReviewPlan): {
  item_ids: number[];
  item_last_checked_ats: (string | null)[];
  unhide_item_ids: number[];
} {
  const items = [...reuses.values()].filter(
    (item) => !isFailedCheck(item.id, item.last_checked_at),
  );
  return {
    item_ids: items.map((item) => item.id),
    item_last_checked_ats: items.map((item) =>
      savedCheckedAt(item.id, item.last_checked_at),
    ),
    unhide_item_ids: items
      .filter((item) => item.is_hidden)
      .map((item) => item.id),
  };
}
