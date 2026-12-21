import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";

// D-148：開いている間に一度画面に出した、サーバーで描いた画面の印（renderId）。
// Next.js が手元に残した画面を使い回したとき（同じ印の画面がもう一度出たとき）を見分けるため。メモリだけに持つ
const shown = new Set<string>();

// D-235：長押しのプレビュー（SC-05-14）が画面全体を先に読んだ画面のパスと、読み始めた時刻。メモリだけに持つ
const prefetched = new Map<string, number>();
// 先に読んだ画面を Next.js が手元に残す時間（staleTimes.static の既定の5分）
const PREFETCH_KEPT_MS = 5 * 60 * 1000;

/**
 * D-235：path の画面全体を先に読んだことを覚える。先に読んだ画面は、届いてから開くまでに時間がたっていることがあるので、
 * 開いたときは使い回した画面と同じく、最後に見ていた状態で始めて裏で読み直す（useReusedRender が true を返す）
 */
export function rememberPrefetched(path: string): void {
  prefetched.set(path, Date.now());
}

function wasPrefetched(path: string): boolean {
  const at = prefetched.get(path);
  return at !== undefined && Date.now() - at < PREFETCH_KEPT_MS;
}

/**
 * D-148：この画面が、手元に残した画面を使い回して出したものか（一度開いた画面へもう一度移った・戻る・進む）。
 * サーバーから届いたばかりの画面では false。出した時点で決め、読み直して新しい印が届いたら false になる。
 * renderId はページ（Server Component）が描くたびに作る印（crypto.randomUUID）。
 * D-235：プレビューが先に読んだ画面を初めて出したときも true にする
 */
export function useReusedRender(renderId: string): boolean {
  const pathname = usePathname();
  const [reusedId] = useState(() =>
    shown.has(renderId) || wasPrefetched(pathname) ? renderId : null,
  );
  useEffect(() => {
    shown.add(renderId);
    prefetched.delete(pathname);
  }, [renderId, pathname]);
  return reusedId === renderId;
}

// D-148：画面ごとに、最後に分かっている内容（サーバーが描いた・読み直した・保存できた内容）。
// 使い回した画面は最初に開いたときの内容を持ち続けるので、もう一度開いたときはこちらから始める
// （保存した後に開くと、保存の前の内容が一瞬出ないように）。キーは画面と対象ごとに決め、同じキーには同じ形の値だけを入れる。
// メモリだけに持ち、ブラウザには保存しない。ログイン・ログアウトの後はページを読み込み直す（lib/reloadTo.ts）
const lastKnown = new Map<string, unknown>();

/**
 * D-148：保存できた内容を、最後に分かっている内容へ重ねる。まだ覚えていなければ base に重ねる。
 * 画面の中で保存した後にもう一度開いたとき、読み直しを待たずに保存した内容から始めるために使う
 */
export function rememberSavedValue<T extends object>(
  key: string,
  base: T,
  saved: Partial<T>,
): void {
  lastKnown.set(key, {
    ...((lastKnown.get(key) as T | undefined) ?? base),
    ...saved,
  });
}

/**
 * D-258：最後に分かっている内容。まだ覚えていなければ undefined。
 * 長押しのプレビューで、前に開いた公開リストの中身を読み直しを待たずに出すために使う
 */
export function rememberedValue<T>(key: string): T | undefined {
  return lastKnown.get(key) as T | undefined;
}

/**
 * D-148：キーが prefix で始まる、覚えた内容をすべて書き換える。ある画面で保存した結果を、
 * 条件（検索の言葉・ページ）ごとに覚えた別の画面にも重ねるときに使う（例：SC-11 のいいねを SC-10 の一覧へ、D-203）
 */
export function reviseRememberedValues<T>(
  prefix: string,
  revise: (value: T) => T,
): void {
  for (const [key, value] of lastKnown) {
    if (key.startsWith(prefix)) lastKnown.set(key, revise(value as T));
  }
}

/**
 * D-148：使い回して出した画面なら、出した直後に裏で read を呼び、届いた値を返す。
 * 使い回したときは、読み直しが届くまで（読み直せなかったときも）最後に分かっている内容（memoryKey）を返し、
 * サーバーが描いたばかりの画面ではサーバーが描いた値（initial）を返す。
 * router.refresh は手元に残したほかの画面（自分のリスト一覧など）も捨て、戻るときにサーバーを待つことになるので、
 * 画面の中身だけをこれで読み直す。読み直せなかったときは onFailure を呼ぶ（自動では送り直さない）
 */
export function useReusedValue<T>(
  renderId: string,
  memoryKey: string,
  initial: T,
  read: () => Promise<T>,
  onFailure: (failure: unknown) => void,
): T {
  const reused = useReusedRender(renderId);
  // 使い回したときは、最後に分かっている内容から始める
  const [start] = useState(() => ({
    renderId,
    value: reused
      ? ((lastKnown.get(memoryKey) as T | undefined) ?? initial)
      : initial,
  }));
  // 読み直した値と、どの画面の分か。サーバーが新しく描いた画面には、その画面の値を使う
  const [latest, setLatest] = useState<{ renderId: string; value: T } | null>(
    null,
  );
  const startRead = useEffectEvent(read);
  const handleFailure = useEffectEvent(onFailure);

  // サーバーが描いたばかりの内容は、次に使い回したときのために覚える
  useEffect(() => {
    if (!reused) lastKnown.set(memoryKey, initial);
  }, [reused, memoryKey, initial]);

  useEffect(() => {
    if (!reused) return;
    let cancelled = false;
    startRead().then(
      (value) => {
        if (cancelled) return;
        lastKnown.set(memoryKey, value);
        setLatest({ renderId, value });
      },
      (failure: unknown) => {
        if (!cancelled) handleFailure(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reused, renderId, memoryKey]);

  if (latest?.renderId === renderId) return latest.value;
  return start.renderId === renderId ? start.value : initial;
}
