import type { TouchEvent } from "react";
import { isScreenKeyboardOpen } from "./screenKeyboard";

// 入力中の範囲の下端とキーボードの間に空ける幅
const GAP_PX = 8;
// キーボードの高さが変わってからこの間たったら、念のためもう一度位置を確かめる（なめらかな動きが終わった後）
const SETTLE_MS = 400;
// キーボードが出るのを待つ長さ。これを過ぎたら何もしない
const GIVE_UP_MS = 1500;
// 直す回数の上限（キーボードの高さが段階的に変わるときの分）
const MAX_ADJUSTS = 4;
// 指で押したと見なす動きの幅と長さ。これを超えたらスクロール・長押し（文字の選択）としてブラウザに任せる
const TAP_SLOP_PX = 10;
const TAP_MAX_MS = 500;

let cancelCurrent: (() => void) | null = null;

function isTouchDevice(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

/**
 * D-134（2026-11-30、利用者の報告）：指で操作する端末では、カーソルを置いても Safari に画面を動かさせない。
 * iPhone の Safari は、カーソルを置いた欄を見せるために画面を動かす（見えている欄でも動くことがある）ので、
 * 後から戻すと「一瞬上にずれて戻る」ように見える。preventScroll（Safari 15.5 から効く）で止め、位置は
 * keepAboveKeyboard がキーボードに合わせて1回で決める。パソコンは今までどおり。
 */
export function focusWithoutReveal(field: HTMLElement | null): void {
  field?.focus({ preventScroll: isTouchDevice() });
}

let tapStart: { x: number; y: number; time: number } | null = null;

/**
 * 指で押して離したとき、まだカーソルのない欄なら、Safari に任せずにカーソルを置く（Safari が押した欄へ
 * 画面を動かさないように、focusWithoutReveal を使う）。カーソルは文の最後に置く（押した位置ではない）。
 * 指を動かした（スクロール）・長押し（文字の選択）・もうカーソルがある欄は、ブラウザに任せる。
 * 持ち物の名前・メモの欄（SC-07-8・13）に付ける。
 */
export const focusOnTapProps = {
  onTouchStart(event: TouchEvent<HTMLTextAreaElement>) {
    const touch = event.touches[0];
    tapStart =
      event.touches.length === 1 && touch
        ? { x: touch.clientX, y: touch.clientY, time: event.timeStamp }
        : null;
  },
  onTouchEnd(event: TouchEvent<HTMLTextAreaElement>) {
    const field = event.currentTarget;
    const start = tapStart;
    tapStart = null;
    const touch = event.changedTouches[0];
    if (
      !start ||
      !touch ||
      document.activeElement === field ||
      field.disabled ||
      field.readOnly ||
      Math.hypot(touch.clientX - start.x, touch.clientY - start.y) >
        TAP_SLOP_PX ||
      event.timeStamp - start.time > TAP_MAX_MS
    )
      return;
    event.preventDefault();
    focusWithoutReveal(field);
    field.setSelectionRange(field.value.length, field.value.length);
  },
};

/**
 * D-134・D-142（利用者の指示）：指で操作する端末で、入力中の範囲（持ち物の名前とメモの欄）をキーボードのすぐ上に置く。
 * カーソルは focusWithoutReveal で置き、画面を動かすのはここだけにする（Safari の動きと重ねて2段階に見せない）。
 * - now が false（カーソルを置いた直後）：キーボードが出たら、隠れる分だけなめらかに上げる。
 * - now が true（Enter で続けて足した後）：今すぐ合わせる。キーボードが出ていなければ（外付けのキーボード）、欄が見える所まで動かす。
 * - キーボードがもう出ているときは、どちらも待たずに合わせる。
 * 上へ戻すのはカーソルを置いた時点の位置までにし、もともと見えていた欄では画面を動かさない。指で画面に触れたら止める。
 * まとめ表示の分割表示は、リストの中をスクロールし、見えている範囲に合わせる処理（useKeyboardFit）が別にあるので（D-125）、何もしない。
 * パソコンなど使わない場面では false を返す（呼んだ側で今までどおり scrollIntoView する）。
 */
export function keepAboveKeyboard(
  target: HTMLElement | null,
  now = false,
): boolean {
  cancelCurrent?.();
  cancelCurrent = null;
  const viewport = window.visualViewport;
  if (!target || !viewport || !isTouchDevice()) return false;
  const pane = target.closest<HTMLElement>("[data-split-scroll]");
  if (pane && getComputedStyle(pane).overflowY !== "visible") return true;

  const startScroll = window.scrollY;
  let adjusts = 0;
  let settleTimer = 0;

  function adjust(behavior: ScrollBehavior) {
    if (!target?.isConnected || !viewport) return stop();
    if (!isScreenKeyboardOpen(viewport)) return;
    const rect = target.getBoundingClientRect();
    const visibleTop = viewport.offsetTop;
    const visibleBottom = viewport.offsetTop + viewport.height;
    // 下端をキーボードのすぐ上にそろえる。範囲が見える高さより大きいときは、上端が隠れないようにする
    let delta = rect.bottom - (visibleBottom - GAP_PX);
    if (rect.top - delta < visibleTop + GAP_PX) {
      delta = rect.top - (visibleTop + GAP_PX);
    }
    if (delta < 0) {
      delta = Math.max(delta, Math.min(0, startScroll - window.scrollY));
    }
    // 合っていても、キーボードの高さが後から変わったときに直せるよう、待つ長さの間は聞き続ける
    if (Math.abs(delta) < 2) return;
    adjusts += 1;
    window.scrollBy({ top: delta, behavior });
    if (adjusts >= MAX_ADJUSTS) stop();
  }

  function onResize() {
    // キーボードが出た（高さが変わった）ら待たずに合わせる。Safari の動きはないので、なめらかに1回で動かす
    adjust("smooth");
    schedule();
  }

  function schedule() {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => adjust("smooth"), SETTLE_MS);
  }

  const giveUpTimer = window.setTimeout(stop, GIVE_UP_MS);
  function stop() {
    window.clearTimeout(settleTimer);
    window.clearTimeout(giveUpTimer);
    viewport?.removeEventListener("resize", onResize);
    window.removeEventListener("touchstart", stop, true);
    if (cancelCurrent === stop) cancelCurrent = null;
  }

  viewport.addEventListener("resize", onResize);
  window.addEventListener("touchstart", stop, { capture: true, passive: true });
  cancelCurrent = stop;
  // キーボードがもう出ているとき（Enter で続けて足した・名前とメモの欄を行き来した）は、待たずに合わせる
  if (isScreenKeyboardOpen(viewport)) adjust(now ? "instant" : "smooth");
  else if (now) target.scrollIntoView({ block: "nearest" });
  return true;
}
