import type { PackingListDetail } from "@/types/api";

// 覚えておくリストの数。古いものから捨てる
const MAX_SNAPSHOTS = 20;

// D-148：開いている間に最後に見ていたリストの内容（自分のリストの内容とまとめ表示で分ける）。メモリだけに持ち、ブラウザには保存しない
const snapshots = new Map<string, PackingListDetail>();

/** 覚える場所。同じリストでも、自分のリストの内容（SC-07）とまとめ表示（SC-20）ごとに分ける */
export function snapshotKey(listId: number, combinedViewId?: number): string {
  return combinedViewId === undefined
    ? `list-${listId}`
    : `combined-${combinedViewId}-${listId}`;
}

/** 画面に出しているリストの内容を覚える */
export function rememberList(key: string, list: PackingListDetail): void {
  snapshots.delete(key);
  snapshots.set(key, list);
  if (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest !== undefined) snapshots.delete(oldest);
  }
}

/** 最後に見ていたリストの内容。なければ undefined */
export function lastSeenList(key: string): PackingListDetail | undefined {
  return snapshots.get(key);
}
