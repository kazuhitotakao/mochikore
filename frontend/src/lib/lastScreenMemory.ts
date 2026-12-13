"use client";

import { readStored, writeStored } from "./deviceMemory";
import {
  LAST_SCREEN_KEY,
  NOT_REMEMBERED,
  RESTORE_KEY,
  RESUME_COOKIE,
  STANDALONE_MEDIA,
  resumePath,
} from "./lastScreen";

// D-182：ホーム画面から開き直したときに戻す、最後の画面とスクロールの位置。開き直した直後の移動は
// lib/lastScreen.ts の <head> の文、覚える・位置を戻すのは components/LastScreenSync.tsx。

export type LastScreen = {
  /** パスと、残してよい ? の後ろ（KEPT_PARAMS） */
  url: string;
  /** 画面のスクロールの位置 */
  scrollY: number;
  /** まとめ表示の分割表示（D-125）の上下それぞれの位置。キーはリストの ID */
  panes?: Record<string, number>;
};

// ? の後ろは、画面の形を決める値だけを残す。検索の言葉（公開リストの keyword）などの中身と、
// 一度だけ出す通知の印（verified・copied など）は覚えない
const KEPT_PARAMS = new Set([
  "from",
  "show_checked",
  // D-232：繰り返し利用のグループごとのチェック済みの表示（グループのIDだけ）
  "shown_groups",
  "category",
  "sort",
  "page",
]);

export function isStandalone(): boolean {
  return (
    window.matchMedia(STANDALONE_MEDIA).matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

// 忘れた後は、このページを離れるときにも覚え直さない。ログアウト（reloadTo）・なくなった画面からの移動
// （LastScreenFallback）では、移る間に離れる画面が見えなくなり、その画面を覚えてしまうため
let forgotten = false;

/** 今の画面を最後の画面として覚える。画面を離れる（アプリを閉じる・ほかのアプリへ移る）ときに呼ぶ */
export function rememberLastScreen(): void {
  if (forgotten) return;
  const { pathname, searchParams } = new URL(window.location.href);
  if (NOT_REMEMBERED.some((pattern) => pattern.test(pathname))) return;

  const kept = new URLSearchParams();
  for (const [key, value] of searchParams) {
    if (KEPT_PARAMS.has(key)) kept.append(key, value);
  }
  const search = kept.toString();

  const panes: Record<string, number> = {};
  for (const scroller of document.querySelectorAll<HTMLElement>(
    "[data-split-pane] [data-split-scroll]",
  )) {
    const listId =
      scroller.closest<HTMLElement>("[data-split-pane]")?.dataset.listId;
    if (listId && scroller.scrollTop > 0) {
      panes[listId] = Math.round(scroller.scrollTop);
    }
  }

  const screen: LastScreen = {
    url: search ? `${pathname}?${search}` : pathname,
    scrollY: Math.round(window.scrollY),
    ...(Object.keys(panes).length > 0 && { panes }),
  };
  writeStored(LAST_SCREEN_KEY, JSON.stringify(screen));
}

/** ログイン・ログアウトの区切りで忘れる（同じ端末の別の人が、前の人の画面から始まらないように）。このページではもう覚えない */
export function forgetLastScreen(): void {
  forgotten = true;
  writeStored(LAST_SCREEN_KEY, null);
  clearResumeCookie();
}

// D-220：Cookie を残す長さ。閉じたまま何日もたってから開いても、覚えた画面から始めるため（localStorage と同じく期限で忘れない）
const RESUME_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

/**
 * D-220：覚えた画面を、閉じて開き直したときにサーバーが移す先として Cookie に書く。画面が見えなくなったときに呼ぶ。
 * 覚えた画面が一覧（開き先）や覚えない画面なら書かない（サーバーは移さず、今までどおり一覧から始まる）
 */
export function writeResumeCookie(): void {
  let url: unknown = null;
  try {
    const raw = readStored(LAST_SCREEN_KEY);
    url = raw === null ? null : (JSON.parse(raw) as { url?: unknown }).url;
  } catch {
    url = null;
  }
  const path = typeof url === "string" ? resumePath(url) : null;
  if (!path) return clearResumeCookie();
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${RESUME_COOKIE}=${encodeURIComponent(path)}; Path=/; Max-Age=${RESUME_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

/** D-220：移す先を消す。アプリへ戻った（閉じなかった）とき・ページを離れるとき・忘れるときに呼ぶ */
export function clearResumeCookie(): void {
  document.cookie = `${RESUME_COOKIE}=; Path=/; Max-Age=0`;
}

// 開き直した直後に <head> の文が渡した分。最初に読んだときに sessionStorage から消し、このページを開いている間だけ持つ
let restored: LastScreen | null | undefined;

/** 開き直した直後なら、戻す画面と位置を返す（そうでなければ null） */
export function restoredScreen(): LastScreen | null {
  if (restored !== undefined) return restored;
  restored = null;
  try {
    const raw = window.sessionStorage.getItem(RESTORE_KEY);
    window.sessionStorage.removeItem(RESTORE_KEY);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    if (isLastScreen(value)) restored = value;
  } catch {
    // 読めないときは戻さない（一番上から）
  }
  return restored;
}

/** 今の画面が、開き直して戻した画面か */
export function isRestoredScreen(screen: LastScreen): boolean {
  return screen.url === window.location.pathname + window.location.search;
}

/** 開き直して戻したまとめ表示（path）なら、そのリストの分割表示での位置を返す */
export function restoredPaneTop(
  path: string,
  listId: string,
): number | undefined {
  const screen = restoredScreen();
  if (!screen || screen.url.split("?", 1)[0] !== path) return undefined;
  return screen.panes?.[listId];
}

function isLastScreen(value: unknown): value is LastScreen {
  if (typeof value !== "object" || value === null) return false;
  const { url, scrollY, panes } = value as Record<string, unknown>;
  return (
    typeof url === "string" &&
    typeof scrollY === "number" &&
    Number.isFinite(scrollY) &&
    (panes === undefined ||
      (typeof panes === "object" &&
        panes !== null &&
        Object.values(panes).every(
          (top) => typeof top === "number" && Number.isFinite(top),
        )))
  );
}
