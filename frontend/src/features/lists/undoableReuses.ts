import type {
  PackingListItem,
  ReopenedGroup,
  ReusedItem,
  UndoReuseResult,
} from "@/types/api";
import { isOnList } from "./shownContents";

// D-272：「元に戻す」「取り消す」より先に、ほかのメンバーが項目を変えていたとき（Laravel は何も変えない）
export const UNDO_REUSE_REFUSED_MESSAGE =
  "ほかのメンバーが変更したため、元に戻せませんでした。";

// 追加した後の状態。checkedAt は、追加した項目の前回のチェック（追加では変わらない）
type Reuse = { reused: ReusedItem; checkedAt: string | null };

// D-289（利用者が案から選んだ）：「いつもの」などから追加した項目の、追加する前の状態。画面下の「元に戻す」が消えた後も
// 「選んで追加」の「追加済み」の行から取り消せるよう、アプリを開いている間だけメモリに持つ（ブラウザには保存しない）。
// パネルを閉じても、ほかの画面へ移っても残すので、画面の部品ではなくここに持つ。ログアウトの後は残らない（lib/reloadTo）
const reuses = new Map<number, Reuse>();

// D-293：追加で再表示したグループの、再表示する前の状態。グループごとに持ち、2回に分けて追加した項目をどの順に取り消しても、
// 最後の1件でグループごと隠した状態へ戻せるようにする
const reopenedGroups = new Map<number, ReopenedGroup>();

/**
 * 「選んで追加」で追加できた。saved は追加した後の項目、reused は追加する前の状態、reopened は再表示したグループの前の状態
 * （どれも API-34・101 の応答）。写真の新しい項目を足すために再表示しただけのグループ（D-307）は、取り消す項目がないので覚えない
 */
export function rememberReuses(
  saved: PackingListItem[],
  reused: ReusedItem[],
  reopened: ReopenedGroup[] = [],
): void {
  const savedById = new Map(saved.map((item) => [item.id, item]));
  const reusedGroupIds = new Set(
    reused.map(({ id }) => savedById.get(id)?.group_id),
  );
  for (const group of reopened) {
    if (reusedGroupIds.has(group.id)) reopenedGroups.set(group.id, group);
  }
  for (const entry of reused) {
    const item = savedById.get(entry.id);
    if (item) {
      reuses.set(entry.id, { reused: entry, checkedAt: item.last_checked_at });
    }
  }
}

/** 追加する前の状態へ戻した・戻せなかった。次に手で外したときに「取り消す」を出さないよう忘れる */
export function forgetReuse(itemId: number): void {
  reuses.delete(itemId);
}

/**
 * 追加を取り消せる項目なら、追加する前の状態。追加したまま今日のリストにあり、その後にチェックしていない（前回のチェックが
 * 追加したときと同じ）ときだけ。ほかのメンバーが変えたかまでは分からないので、最後は Laravel が確かめる（API-11 の undo_reuse）
 */
export function undoableReuse(item: PackingListItem): ReusedItem | null {
  const reuse = reuses.get(item.id);
  return reuse && isOnList(item) && item.last_checked_at === reuse.checkedAt
    ? reuse.reused
    : null;
}

/** D-293：隠していた項目（reused）の追加で再表示した、項目のグループの前の状態。取り消すときに添える。なければ undefined */
export function reopenedGroupOf(
  item: PackingListItem,
  reused: ReusedItem,
): ReopenedGroup | undefined {
  return reused.was_hidden && item.group_id !== null
    ? reopenedGroups.get(item.group_id)
    : undefined;
}

/** グループごと隠した・手で再表示した。古い状態へ戻さないよう忘れる */
export function forgetReopenedGroup(groupId: number): void {
  reopenedGroups.delete(groupId);
}

/** 追加する前の状態へ戻す API-11 の本文。前回のチェックと履歴は変わらない（D-272・D-285） */
export function undoReuseBody(
  { was_checked, was_hidden }: Omit<ReusedItem, "id">,
  // D-293：再表示したグループの前の状態。見えている項目がなくなったら、Laravel がグループごと隠す
  reopened?: ReopenedGroup,
) {
  return {
    ...(was_checked && { is_checked: true }),
    ...(was_hidden && { is_hidden: true }),
    undo_reuse: true,
    ...(was_hidden && reopened && { reopened_group: reopened }),
  };
}

/**
 * 追加する前の状態へ戻せたか。ほかのメンバーが先に変えていたら、Laravel は何も変えずに今の項目を返す。
 * D-293：グループごと隠した状態へ戻したときは、項目の is_hidden は false で返る
 */
export function isReuseUndone(
  saved: UndoReuseResult,
  { was_checked, was_hidden }: Omit<ReusedItem, "id">,
): boolean {
  return (
    (!was_checked || saved.is_checked) &&
    (!was_hidden || saved.is_hidden || saved.is_group_hidden === true)
  );
}
