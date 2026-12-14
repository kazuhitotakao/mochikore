import type { PackingListDetail } from "@/types/api";
import { nextRevision } from "./memoryRevision";

// 覚えておくリストの数。古いものから捨てる
const MAX_SNAPSHOTS = 20;

type Snapshot = {
  list: PackingListDetail;
  // D-198：覚えたときの番号（memoryRevision）。自分のリスト一覧を読んだ後に覚えたものだけを一覧に重ねる
  revision: number;
  // D-198：この画面で中身（名前・メモ・並び・グループ・リスト名など、チェックは除く）が変わった時刻。
  // サーバーはそのときリストの更新日時を新しくする（D-24・D-25）ので、一覧の更新日の並びに使う。変えていなければ null
  changedAt: string | null;
};

// D-148：開いている間に最後に見ていたリストの内容（自分のリストの内容とまとめ表示で分ける）。メモリだけに持ち、ブラウザには保存しない
const snapshots = new Map<string, Snapshot>();

/** 覚える場所。同じリストでも、自分のリストの内容（SC-07）とまとめ表示（SC-20）ごとに分ける */
export function snapshotKey(listId: number, combinedViewId?: number): string {
  return combinedViewId === undefined
    ? `list-${listId}`
    : `combined-${combinedViewId}-${listId}`;
}

/**
 * 画面に出しているリストの内容を覚える。changedAt は、この画面で中身を変えた時刻（変えていなければ null。
 * 前に覚えた時刻は、画面を開き直しても残す）
 */
export function rememberList(
  key: string,
  list: PackingListDetail,
  changedAt: string | null = null,
): void {
  const before = snapshots.get(key);
  snapshots.delete(key);
  snapshots.set(key, {
    list,
    revision: nextRevision(),
    changedAt:
      changedAt ??
      (before && before.list.id === list.id ? before.changedAt : null),
  });
  if (snapshots.size > MAX_SNAPSHOTS) {
    const oldest = snapshots.keys().next().value;
    if (oldest !== undefined) snapshots.delete(oldest);
  }
}

/** 最後に見ていたリストの内容。なければ undefined */
export function lastSeenList(key: string): PackingListDetail | undefined {
  return snapshots.get(key)?.list;
}

/**
 * keys のうち、最後に覚えたリストの内容。なければ undefined。D-234：まとめ表示のプレビューは、同じリストを
 * 自分のリストの内容（またはプレビュー）とそのまとめ表示のどちらで最後に見たかにかかわらず、新しい方をすぐ出す
 */
export function newestSeenList(keys: string[]): PackingListDetail | undefined {
  let newest: Snapshot | undefined;
  for (const key of keys) {
    const snapshot = snapshots.get(key);
    if (snapshot && (!newest || newest.revision < snapshot.revision)) {
      newest = snapshot;
    }
  }
  return newest?.list;
}

/**
 * D-198：revision より後に覚えたリストの内容を、リストごとに最も新しいものだけ返す
 * （同じリストを自分のリストの内容とまとめ表示の両方で見ていたら、後に覚えた方）。
 */
export function listsSeenSince(
  revision: number,
): Map<number, { list: PackingListDetail; changedAt: string | null }> {
  const latest = new Map<number, Snapshot>();
  for (const snapshot of snapshots.values()) {
    if (snapshot.revision <= revision) continue;
    const known = latest.get(snapshot.list.id);
    if (!known || known.revision < snapshot.revision) {
      latest.set(snapshot.list.id, snapshot);
    }
  }
  return new Map(
    [...latest].map(([id, { list, changedAt }]) => [id, { list, changedAt }]),
  );
}
