"use client";

import type { RealtimeConfig } from "@/lib/realtime/types";
import type {
  Category,
  CombinedView,
  ListSort,
  PackingListDetail,
  PackingListSummary,
  PublicListsSummary,
} from "@/types/api";

// D-304（利用者の指示）：この端末で開いたリストの中身を、ブラウザの Cache Storage に覚える。通信できないときに、
// features/offline/OfflineScreen がここから画面を出す。Service Worker（public/sw.js）も、覚えている画面かを同じ場所で確かめる
// （名前とパスの決まりは sw.js と同じにする。tests/offlineContents.test.mjs で確かめる）。
// 覚えないもの：写真・限定公開のリンク・招待リンク・メールアドレス。ログイン・ログアウトの区切りで全部消す（lib/reloadTo）

export const CONTENTS_CACHE = "mochikore-contents";
export const CONTENTS_PATH = "/offline-contents/";
const SAVED_AT_HEADER = "X-Saved-At";
/** 覚えるリストの数。古いものから捨てる */
export const MAX_OFFLINE_LISTS = 30;
/** 開いていないリストを覚えておく長さ */
export const OFFLINE_LIST_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// 続けて変わったとき（チェックを続けて付けたなど）に、まとめて1回だけ書くまでの時間
const WRITE_DELAY_MS = 300;

/** 自分のリスト一覧（SC-05）。形は OwnListIndex が最後に出していた一覧と同じ */
export type OfflineIndex = {
  lists: PackingListSummary[];
  listSort: ListSort;
  combinedViews: CombinedView[];
  combinedViewSort: ListSort;
  publicListsSummary: PublicListsSummary;
};

/** どのリストでも使うもの（カテゴリーの選択肢と、共同編集の接続先） */
export type OfflineCommon = {
  categories: Category[];
  realtime: RealtimeConfig | null;
};

type ContentsOf = {
  index: OfflineIndex;
  common: OfflineCommon;
  [list: `list-${number}`]: PackingListDetail;
  [combined: `combined-${number}`]: CombinedView;
};

export type OfflineKey = keyof ContentsOf;

const SCREEN_PATH = /^\/(lists|combined)\/([1-9][0-9]*)$/;

/** 画面のパス → 覚えた場所の名前。通信できないときに出さない画面は null（sw.js の contentsKey と同じ） */
export function offlineKeyOf(
  pathname: string,
): "index" | `list-${number}` | `combined-${number}` | null {
  if (pathname === "/lists") return "index";
  const match = SCREEN_PATH.exec(pathname);
  if (!match) return null;
  const id = Number(match[2]);
  return match[1] === "lists" ? `list-${id}` : `combined-${id}`;
}

export type StoredContents<T> = { data: T; savedAt: number };

function hasCacheStorage(): boolean {
  // https（と localhost）でないページ・古いブラウザにはない
  return typeof window !== "undefined" && "caches" in window;
}

const waiting = new Map<OfflineKey, unknown>();
// このページで最後に書いた内容。同じ内容は書き直さない
const written = new Map<OfflineKey, string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let onFirstWrite: (() => void) | null = null;
// ログイン・ログアウトの区切りで消した後は、ページを移るまでに画面が変わっても、もう覚えない
let forgotten = false;
// 書く・直す・消すを、頼んだ順に1つずつ行う（読んで書き戻す間に、別の書き込みを消さないように）
let tail: Promise<void> = Promise.resolve();

function enqueue(work: () => Promise<void>): Promise<void> {
  // 容量の不足・プライベートブラウズなどで書けなくても、画面はそのまま使える
  tail = tail.then(work).catch(() => undefined);
  return tail;
}

function openContents(): Promise<Cache> {
  return window.caches.open(CONTENTS_CACHE);
}

function put(
  cache: Cache,
  key: OfflineKey,
  json: string,
  savedAt: number,
): Promise<void> {
  return cache.put(
    CONTENTS_PATH + key,
    new Response(json, {
      headers: {
        "Content-Type": "application/json",
        [SAVED_AT_HEADER]: String(savedAt),
      },
    }),
  );
}

/** 最初に書くときに呼ぶもの（Service Worker の登録。リストを開いた人の端末にだけ入れる） */
export function onFirstOfflineWrite(start: () => void): void {
  onFirstWrite = start;
}

/** 画面に出している内容を覚える（少し待ってから、最後の内容だけを書く） */
export function saveOffline<K extends OfflineKey>(
  key: K,
  data: ContentsOf[K],
): void {
  if (forgotten || !hasCacheStorage()) return;
  waiting.set(key, data);
  if (timer === null) timer = setTimeout(flushOffline, WRITE_DELAY_MS);
}

/** 待っている分を今書く。画面が見えなくなったとき（アプリを閉じる前）にも呼ぶ */
export function flushOffline(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (waiting.size === 0) return;
  const entries = [...waiting];
  waiting.clear();
  void enqueue(async () => {
    if (forgotten) return;
    const cache = await openContents();
    for (const [key, data] of entries) {
      const json = JSON.stringify(data);
      if (written.get(key) === json) continue;
      const isNewList = key.startsWith("list-") && !written.has(key);
      await put(cache, key, json, Date.now());
      written.set(key, json);
      if (isNewList) await dropOldLists(cache);
    }
    onFirstWrite?.();
    onFirstWrite = null;
  });
}

// 30件を超えた分と、30日開いていない分を捨てる
async function dropOldLists(cache: Cache): Promise<void> {
  const lists: { request: Request; savedAt: number }[] = [];
  for (const request of await cache.keys()) {
    if (!keyOf(request).startsWith("list-")) continue;
    const response = await cache.match(request);
    lists.push({
      request,
      savedAt: Number(response?.headers.get(SAVED_AT_HEADER)),
    });
  }
  lists.sort((a, b) => b.savedAt - a.savedAt);
  const oldest = Date.now() - OFFLINE_LIST_MAX_AGE_MS;
  for (const [index, { request, savedAt }] of lists.entries()) {
    if (index >= MAX_OFFLINE_LISTS || savedAt < oldest) {
      await cache.delete(request);
    }
  }
}

function keyOf(request: Request): string {
  return new URL(request.url).pathname.slice(CONTENTS_PATH.length);
}

/** 覚えた内容を読む。なければ null。まだ書いていない分があれば、書いてから読む */
export async function readOffline<K extends OfflineKey>(
  key: K,
): Promise<StoredContents<ContentsOf[K]> | null> {
  if (!hasCacheStorage()) return null;
  flushOffline();
  await tail;
  try {
    const response = await (await openContents()).match(CONTENTS_PATH + key);
    if (!response) return null;
    return {
      data: (await response.json()) as ContentsOf[K],
      savedAt: Number(response.headers.get(SAVED_AT_HEADER)),
    };
  } catch {
    return null;
  }
}

/** 覚えた内容の一部を直す。覚えていなければ何もしない。覚えた日時（開いた日時）は変えない */
export function reviseOffline<K extends OfflineKey>(
  key: K,
  revise: (data: ContentsOf[K]) => ContentsOf[K],
): void {
  if (forgotten || !hasCacheStorage()) return;
  flushOffline();
  void enqueue(async () => {
    if (forgotten) return;
    const cache = await openContents();
    const response = await cache.match(CONTENTS_PATH + key);
    if (!response) return;
    const json = JSON.stringify(
      revise((await response.json()) as ContentsOf[K]),
    );
    await put(
      cache,
      key,
      json,
      Number(response.headers.get(SAVED_AT_HEADER)) || Date.now(),
    );
    written.set(key, json);
  });
}

/** 削除された・外されたリストとまとめ表示を忘れる。渡すのは、今も見られるもの（一覧を読んだとき） */
export function keepOfflineOnly(
  listIds: readonly number[],
  combinedViewIds: readonly number[],
): void {
  if (forgotten || !hasCacheStorage()) return;
  const kept = new Set<string>([
    "index",
    "common",
    ...listIds.map((id) => `list-${id}`),
    ...combinedViewIds.map((id) => `combined-${id}`),
  ]);
  void enqueue(async () => {
    const cache = await openContents();
    for (const request of await cache.keys()) {
      if (!kept.has(keyOf(request))) await forget(cache, request);
    }
  });
}

/** 1つだけ忘れる（開いたら見つからなかったリスト・まとめ表示） */
export function removeOffline(key: OfflineKey): Promise<void> {
  if (!hasCacheStorage()) return Promise.resolve();
  waiting.delete(key);
  return enqueue(async () => {
    const cache = await openContents();
    await forget(cache, new Request(CONTENTS_PATH + key));
  });
}

async function forget(cache: Cache, request: Request): Promise<void> {
  await cache.delete(request);
  written.delete(keyOf(request) as OfflineKey);
}

/** 覚えた内容を全部消す（ログインの画面に来たとき。期限切れで移ってきたときも） */
export function clearOffline(): Promise<void> {
  if (!hasCacheStorage()) return Promise.resolve();
  waiting.clear();
  written.clear();
  return enqueue(async () => {
    await window.caches.delete(CONTENTS_CACHE);
  });
}

/** ログイン・ログアウト・会員登録・退会の区切りで全部消す（lib/reloadTo）。このページではもう覚えない */
export function forgetOffline(): Promise<void> {
  forgotten = true;
  return clearOffline();
}
