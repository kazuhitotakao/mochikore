"use client";

import { useSyncExternalStore } from "react";
import { msUntilNextTokyoDay, tokyoDayKey } from "./lastChecked";

// 0時ちょうどは端末の時計のずれで前の日のままになることがあるので、少し待ってから確かめる
const AFTER_MIDNIGHT_MARGIN_MS = 3000;

// 端末の時計で数えた、日本時間の今日
function deviceDay(): string {
  return tokyoDayKey(new Date());
}

// 日付が変わったかもしれないとき（0時を過ぎたとき・画面に戻ったとき）に、今日を数え直すよう知らせる
function subscribe(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;

  function check() {
    onChange();
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(
      check,
      msUntilNextTokyoDay(new Date()) + AFTER_MIDNIGHT_MARGIN_MS,
    );
  }

  // スマホでは、画面を閉じている間はタイマーが進まないので、戻ったときにも確かめる
  function onVisible() {
    if (document.visibilityState === "visible") check();
  }

  schedule();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/**
 * D-122：日本時間の今日（「2026-11-25」の形）を返し、日付が変わったら描き直す。
 * 画面を開いたまま0時を過ぎたとき・別のアプリから戻って日付が変わっていたときに、
 * 「今日」を「1日前」へ変える（D-244）。チェックは自動では外れないので、リストは読み直さない。
 *
 * サーバーが描いた画面（SC-07・SC-20）では、ページが描いた日（renderedDay）を渡す。サーバーが描くときと、
 * それを端末が引き継ぐときはその日で数え、引き継いだ後に端末の今日へ切り替える。はじめから端末の今日で数えると、
 * 0時をまたいで開いたとき・端末の時計がずれているときに、「n日前」の文字と読み上げ文がサーバーの描いた日数のまま残る
 * （React は引き継ぐときの食い違いを直さない）
 */
export function useTokyoDay(renderedDay?: string): string {
  return useSyncExternalStore(
    subscribe,
    deviceDay,
    () => renderedDay ?? deviceDay(),
  );
}
