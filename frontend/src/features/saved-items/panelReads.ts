/**
 * D-298：「選んで追加」（SC-08）の読み込みの決まり。通信できないときも、出せる候補を出して選べるようにする。
 * - 開いたとき・通信が戻ったときの読み込みの失敗は、赤いエラーにしない
 * - 一括追加に使う版（grouping_revision）が読めていなければ、「追加」を押したときに読んでから送る
 * - 同じ通信を重ねて送らない。失敗しても、自分では送り直さない
 */

// 読み込んだ結果。どの読み込みの結果かを key で区別し、古い結果を表示しない
export type Loaded<T> =
  { key: string; rows: T[] } | { key: string; failed: true };

/** 今の読み込み（key）が失敗で終わったか。通信が戻ったときに読み直すものを決める */
export function readFailed<T>(loaded: Loaded<T> | null, key: string): boolean {
  return loaded?.key === key && "failed" in loaded;
}

/**
 * 一覧に出す候補。今の読み込み（key）で読めた候補があればそれを出す。
 * 読んでいる間・読み直しに失敗したときは、前に読んだ候補（remembered）があればそれを出す（D-176）。
 * どちらもなければ、読んでいる間は null、失敗していれば失敗の印を返す
 */
export function shownCandidates<T>(
  loaded: Loaded<T> | null,
  key: string,
  remembered: T[] | undefined,
): Loaded<T> | null {
  const current = loaded?.key === key ? loaded : null;
  if (current && "rows" in current) return current;
  if (remembered) return { key, rows: remembered };
  return current;
}

/**
 * 一括追加に使う版（grouping_revision、API-29）を読んで持つ。
 * 開いたとき・通信が戻ったとき・「追加」を押したときのどこから呼んでも、読んでいる途中なら同じ通信の結果を待つ
 */
export function createRevisionReader(
  fetchRevision: (userActivity: boolean) => Promise<number>,
) {
  let known: number | null = null;
  let pending: Promise<number> | null = null;

  return {
    /** 読めている版。読めていなければ null */
    known: (): number | null => known,
    /** 読めていなくて、読んでいる途中でもない（通信が戻ったときに読み直す） */
    needsRead: (): boolean => known === null && pending === null,
    /** 409 の後に読み直した版を入れる */
    set(value: number) {
      known = value;
    },
    /** 版を読む。userActivity は、自動の通信（通信が戻ったとき）だけ false にする（D-36） */
    read(userActivity: boolean): Promise<number> {
      pending ??= fetchRevision(userActivity)
        .then((value) => {
          known = value;
          return value;
        })
        .finally(() => {
          pending = null;
        });
      return pending;
    },
  };
}
