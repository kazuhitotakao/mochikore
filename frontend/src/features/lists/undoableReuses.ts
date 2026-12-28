import type { PackingListItem, ReusedItem } from "@/types/api";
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

/** 「選んで追加」で追加できた。saved は追加した後の項目、reused は追加する前の状態（どちらも API-34 の応答） */
export function rememberReuses(
  saved: PackingListItem[],
  reused: ReusedItem[],
): void {
  const savedById = new Map(saved.map((item) => [item.id, item]));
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

/** 追加する前の状態へ戻す API-11 の本文。前回のチェックと履歴は変わらない（D-272・D-285） */
export function undoReuseBody({ was_checked, was_hidden }: ReusedItem) {
  return {
    ...(was_checked && { is_checked: true }),
    ...(was_hidden && { is_hidden: true }),
    undo_reuse: true,
  };
}
