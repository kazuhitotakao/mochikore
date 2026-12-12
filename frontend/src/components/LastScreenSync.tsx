"use client";

import { useEffect } from "react";
import {
  clearResumeCookie,
  isRestoredScreen,
  isStandalone,
  rememberLastScreen,
  restoredScreen,
  writeResumeCookie,
} from "@/lib/lastScreenMemory";

// 中身が届いてから位置を合わせ続ける長さ。届いた後に、たたんだグループ（D-110）などで高さが変わっても追いつくため
const SETTLE_MS = 1000;
// 中身が届くのを待つ長さ。過ぎたら戻さない（一番上のまま）
const GIVE_UP_MS = 5000;
// 高さが変わらなくなったとみなすコマの数
const STABLE_FRAMES = 10;
const USER_SCROLL_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"];

/**
 * D-182：ホーム画面から開いているときに、画面を離れる（アプリを閉じる・ほかのアプリへ移る）たびに今の画面と
 * スクロールの位置を覚え、開き直した直後は覚えた位置まで下げる。画面には何も出さない。
 * 開き直した画面へ移るのは、サーバー（D-220、app/lists/(index)/layout.tsx）か <head> の文（lib/lastScreen.ts）。
 * iPhone はアプリを閉じるときに pagehide が来ないことがあるので、見えなくなったとき（visibilitychange）にも覚える。
 */
export function LastScreenSync() {
  useEffect(() => {
    if (!isStandalone()) return;
    // D-220：ページを離れる（アプリの中で読み込み直して移る）ときは、移す先の Cookie を書かない。
    // 書くと、移った先が一覧のときにサーバーが離れた画面へ戻してしまう。ブラウザによって pagehide と
    // visibilitychange の順が違うので、pagehide で印を付けて消し、印があれば書かない
    let leaving = false;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        rememberLastScreen();
        if (!leaving) writeResumeCookie();
      } else {
        // 閉じずにアプリへ戻ったので、次に一覧を読み込んでも移さない
        clearResumeCookie();
      }
    };
    const onPageHide = () => {
      leaving = true;
      rememberLastScreen();
      clearResumeCookie();
    };
    const onPageShow = () => {
      leaving = false;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  useEffect(() => {
    const screen = restoredScreen();
    // ログインし直しなどで別の画面に移ったときは戻さない
    if (!screen || screen.scrollY <= 0 || !isRestoredScreen(screen)) return;
    const target = screen.scrollY;

    let frame = 0;
    let stopped = false;
    const startedAt = performance.now();
    let readyAt: number | null = null;
    let lastHeight = -1;
    let stableFrames = 0;

    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      for (const type of USER_SCROLL_EVENTS) {
        window.removeEventListener(type, stop, true);
      }
    };
    // 利用者が自分で動かし始めたら、それ以上は合わせない
    for (const type of USER_SCROLL_EVENTS) {
      window.addEventListener(type, stop, { capture: true, passive: true });
    }

    const step = () => {
      if (stopped) return;
      const now = performance.now();
      // 中身が届くまでの骨組み（loading.tsx）は aria-busy の main を出す
      if (document.querySelector('main[aria-busy="true"]')) {
        if (now - startedAt > GIVE_UP_MS) return stop();
        frame = requestAnimationFrame(step);
        return;
      }
      readyAt ??= now;
      const root = document.documentElement;
      // 覚えた位置まで下がれないとき（項目が減った・隠れた）は、下げられる所まで
      const reachable = Math.min(
        target,
        Math.max(0, root.scrollHeight - window.innerHeight),
      );
      if (Math.abs(window.scrollY - reachable) > 1) {
        window.scrollTo({ top: reachable, behavior: "instant" });
      }
      stableFrames = root.scrollHeight === lastHeight ? stableFrames + 1 : 0;
      lastHeight = root.scrollHeight;
      if (
        (reachable === target && stableFrames >= STABLE_FRAMES) ||
        now - readyAt > SETTLE_MS
      ) {
        return stop();
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return stop;
  }, []);

  return null;
}
