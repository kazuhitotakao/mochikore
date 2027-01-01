import { ApiError, NETWORK_ERROR_MESSAGE, parseApiResponse } from "./errors";

type ClientApiOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  // D-36：利用者の操作による通信だけ期限を延ばす。自動の通信では false にする
  userActivity?: boolean;
  // データを変える通信か。省略すると GET 以外は変える通信として数える。
  // データを変えない POST（共同編集のチャンネルの認可 API-63、写真の読み取り API-99）だけ false にする
  mutates?: boolean;
  // D-170・D-171：data だけでなく meta も読むとき（API-05・65 の並び順）
  includeMeta?: boolean;
  // D-302：返事を待つ時間（ミリ秒）。過ぎたら通信を打ち切り、通信の失敗として扱う。省略すると待ち続ける
  timeoutMs?: number;
  // 利用者が途中でやめるときの合図（写真の読み取りの「やめる」、SC-22-3）。届いたら打ち切り、通信の失敗と同じ形で返す
  signal?: AbortSignal;
};

// D-119・F-35：共同編集では、ほかのメンバーの変更が届くたびにリストを読み直す。
// 送信中の自分の操作の結果を、その前に読んだ古い内容で上書きしないよう、データを変える通信の数を数えておく
let pendingMutations = 0;
let finishedMutations = 0;
const settledListeners = new Set<() => void>();
// pusher-js の接続の番号。データを変える通信に添えると、Laravel が自分の画面を配信先から外す
let realtimeSocketId: string | null = null;

export function setRealtimeSocketId(socketId: string | null): void {
  realtimeSocketId = socketId;
}

/**
 * 送信中の数と、終わった数。読み直しの前後で比べ、間に自分の操作が挟まっていないかを確かめるのに使う。
 */
export function mutationSnapshot(): { pending: number; finished: number } {
  return { pending: pendingMutations, finished: finishedMutations };
}

/**
 * データを変える通信がすべて終わったときに呼ぶ。戻り値を呼ぶと登録を外す。
 */
export function onMutationsSettled(listener: () => void): () => void {
  settledListeners.add(listener);
  return () => {
    settledListeners.delete(listener);
  };
}

/**
 * Client Component から同じサイトの Route Handler（/api/...）を呼ぶ。
 */
export async function clientApi<T>(
  path: string,
  {
    method = "GET",
    body,
    userActivity = true,
    mutates = method !== "GET",
    includeMeta = false,
    timeoutMs,
    signal,
  }: ClientApiOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (userActivity) headers["X-User-Activity"] = "1";
  if (mutates && realtimeSocketId) headers["X-Socket-ID"] = realtimeSocketId;

  // D-302：電波が弱いと、返事が来ないまま待ち続けることがある。待つ時間を決めた通信は、過ぎたら打ち切る
  const abort =
    timeoutMs === undefined && !signal ? null : new AbortController();
  const stop = () => abort?.abort();
  const timer = timeoutMs === undefined ? null : setTimeout(stop, timeoutMs);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);

  if (mutates) pendingMutations += 1;
  try {
    let res: Response;
    try {
      res = await fetch(`/api${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        signal: abort?.signal,
      });
    } catch {
      throw new ApiError(0, "server_error", NETWORK_ERROR_MESSAGE);
    }

    try {
      return await parseApiResponse<T>(res, { includePagination: includeMeta });
    } catch (failure) {
      // 返事の途中で打ち切ったときも、つながらなかったとき（status 0）と同じにする
      if (abort?.signal.aborted) {
        throw new ApiError(0, "server_error", NETWORK_ERROR_MESSAGE);
      }
      throw failure;
    }
  } finally {
    if (timer !== null) clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    if (mutates) {
      pendingMutations -= 1;
      finishedMutations += 1;
      if (pendingMutations === 0) {
        // 呼び出し元が応答を画面へ反映した後に知らせる（先に知らせると、反映の前の内容で読み直しを始めてしまう）
        setTimeout(() => {
          if (pendingMutations === 0) {
            settledListeners.forEach((listener) => listener());
          }
        }, 0);
      }
    }
  }
}
