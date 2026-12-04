import type { GroupingState } from "@/types/api";

/**
 * D-148：グループ整理（SC-09）で最後に分かっている分類。リストごとに、サーバーが描いた内容・読み直した内容
 * （API-29）・保存できた内容（API-30）を覚える。使い回した画面は最初に開いたときの内容を持ち続けるので、
 * もう一度開いたときはこちらから始める（保存した後に開くと、保存の前の分類が一瞬出ないように）。
 * メモリだけに持ち、ブラウザには保存しない。ログイン・ログアウトの後はページを読み込み直す（lib/reloadTo.ts）
 */
const snapshots = new Map<number, GroupingState>();

export function rememberGrouping(listId: number, state: GroupingState) {
  snapshots.set(listId, state);
}

/** 最後に分かっている分類。この画面を開いてから一度も読んでいなければ undefined */
export function lastGrouping(listId: number): GroupingState | undefined {
  return snapshots.get(listId);
}
