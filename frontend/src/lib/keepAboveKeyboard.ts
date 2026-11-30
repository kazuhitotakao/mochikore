import { isScreenKeyboardOpen } from "./screenKeyboard";

// 入力中の範囲の下端とキーボードの間に空ける幅
const GAP_PX = 8;
// 画面の動き（キーボードの出入り・Safari のスクロール）がこの間止まったら、位置を直す
const SETTLE_MS = 120;
// キーボードが出るのを待つ長さ。これを過ぎたら何もしない
const GIVE_UP_MS = 1500;
// 直す回数の上限（Safari が自分でもう一度動かしたときの分）
const MAX_ADJUSTS = 2;

let cancelCurrent: (() => void) | null = null;

/**
 * D-134・D-142（利用者の指示）：指で操作する端末で、入力中の範囲（持ち物の名前とメモの欄）をキーボードのすぐ上に置く。
 * iPhone の Safari は、キーボードに隠れる欄にカーソルを置くと、見えている範囲の真ん中寄りまで画面を上げるので、
 * リマインダーより上がりすぎて見える。キーボードの出入りと Safari のスクロールが落ち着いてから、上がりすぎた分だけ戻す。
 * 戻すのはカーソルを置く前の位置までにし、もともと見えていた欄では画面を動かさない。キーボードに隠れているときは上げる。
 * 指で画面に触れたら、その後は動かさない（利用者のスクロールとぶつけない）。
 * まとめ表示の分割表示は、画面ではなくリストの中をスクロールし、見えている範囲に合わせる処理（useKeyboardFit）が
 * 別にあるので（D-125）、何もしない。
 */
export function keepAboveKeyboard(target: HTMLElement | null): void {
  cancelCurrent?.();
  cancelCurrent = null;
  const viewport = window.visualViewport;
  if (!target || !viewport || !window.matchMedia("(pointer: coarse)").matches)
    return;
  const pane = target.closest<HTMLElement>("[data-split-scroll]");
  if (pane && getComputedStyle(pane).overflowY !== "visible") return;

  // カーソルを置く前の位置。上がりすぎを戻すときも、ここより上へは戻さない
  const startScroll = window.scrollY;
  let adjusts = 0;
  let settleTimer = 0;

  function adjust() {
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
    // 合っていても、Safari が後から動かしたときに直せるよう、待つ長さの間は聞き続ける
    if (Math.abs(delta) < 2) return;
    adjusts += 1;
    window.scrollBy({ top: delta, behavior: "instant" });
    if (adjusts >= MAX_ADJUSTS) stop();
  }

  function schedule() {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(adjust, SETTLE_MS);
  }

  const giveUpTimer = window.setTimeout(stop, GIVE_UP_MS);
  function stop() {
    window.clearTimeout(settleTimer);
    window.clearTimeout(giveUpTimer);
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("touchstart", stop, true);
    if (cancelCurrent === stop) cancelCurrent = null;
  }

  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("touchstart", stop, { capture: true, passive: true });
  cancelCurrent = stop;
  // キーボードがもう出ているとき（Enter で続けて入力する）は、待たずに次の描画で直す（増えた行の分、欄が
  // キーボードに隠れないように）。まだ出ていなければ、出て落ち着くのを待つ
  if (isScreenKeyboardOpen(viewport)) requestAnimationFrame(adjust);
  else schedule();
}
