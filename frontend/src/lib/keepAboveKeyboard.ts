import type { TouchEvent } from "react";
import { expectedKeyboardHeight, isScreenKeyboardOpen } from "./screenKeyboard";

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

// D-134（2026-11-30、利用者の報告）：キーボードが出ている間、画面の下に足す余白の高さ
let headroomPx = 0;
let headroomWatching = false;

/**
 * iPhone の Safari は、スクリプトでスクロールできる範囲をキーボードの分だけ広げない。そのままでは、リストが
 * 短いとき・一番下の追加欄では、上げきれずに欄がキーボードの下に残る。キーボードの高さ（と空ける幅）だけ body の
 * 下に余白（padding）を足して上げられるようにし、キーボードを閉じたら外す。中身が短くて body が伸びないときは、
 * 欄がもともとキーボードより上にあるので上げなくてよい。
 */
function setHeadroom(px: number) {
  if (px === headroomPx) return;
  headroomPx = px;
  document.body.style.paddingBottom = px > 0 ? `${px}px` : "";
  const viewport = window.visualViewport;
  if (px > 0 && viewport && !headroomWatching) {
    headroomWatching = true;
    viewport.addEventListener("resize", () => {
      if (!isScreenKeyboardOpen(viewport)) setHeadroom(0);
    });
  }
}

/**
 * D-134・D-142（利用者の指示）：指で操作する端末で、入力中の範囲（持ち物の名前とメモの欄）をキーボードのすぐ上に置く。
 * カーソルは focusWithoutReveal で置き、画面を動かすのはここだけにする（Safari の動きと重ねて2段階に見せない）。
 * - now が false（カーソルを置いた直後）：前に出たキーボードの高さが分かっていれば、すぐその高さで合わせ始める
 *   （キーボードと一緒に上がる）。キーボードの大きさが届いたら、隠れる分だけなめらかに合わせ直す。
 * - now が true（Enter で続けて足した後）：今すぐ合わせる。キーボードが出ていなければ（外付けのキーボード）、欄が見える所まで動かす。
 * - キーボードがもう出ているときは、どちらも待たずに合わせる。
 * 上へ戻すのはカーソルを置いた時点の位置までにし、もともと見えていた欄では画面を動かさない。指で画面に触れたら止める。
 * まとめ表示の分割表示（D-125）では、画面ではなくそのリストの入れ物（data-split-scroll）の中を動かす。入れ物の高さは
 * useKeyboardFit が見えている範囲に合わせるので、それを待ってから合わせる。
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
  const container =
    pane && getComputedStyle(pane).overflowY !== "visible" ? pane : null;
  const scrollTop = () => (container ? container.scrollTop : window.scrollY);

  const startScroll = scrollTop();
  let adjusts = 0;
  let settleTimer = 0;

  // predict：キーボードがまだ出ていないとき、前に出た高さで見込んで合わせる
  function adjust(behavior: ScrollBehavior, predict = false) {
    if (!target?.isConnected || !viewport) return stop();
    const open = isScreenKeyboardOpen(viewport);
    const expected = expectedKeyboardHeight();
    if (!open && !(predict && expected > 0)) return;
    const keyboard = open ? window.innerHeight - viewport.height : expected;
    if (!container) setHeadroom(keyboard + GAP_PX);
    let visibleTop = open ? viewport.offsetTop : 0;
    let visibleBottom = open
      ? viewport.offsetTop + viewport.height
      : window.innerHeight - expected;
    if (container) {
      const box = container.getBoundingClientRect();
      visibleTop = Math.max(visibleTop, box.top);
      visibleBottom = Math.min(visibleBottom, box.bottom);
    }
    const rect = target.getBoundingClientRect();
    // 下端をキーボードのすぐ上にそろえる。範囲が見える高さより大きいときは、上端が隠れないようにする
    let delta = rect.bottom - (visibleBottom - GAP_PX);
    if (rect.top - delta < visibleTop + GAP_PX) {
      delta = rect.top - (visibleTop + GAP_PX);
    }
    if (delta < 0) {
      delta = Math.max(delta, Math.min(0, startScroll - scrollTop()));
    }
    // 合っていても、キーボードの高さが後から変わったときに直せるよう、待つ長さの間は聞き続ける
    if (Math.abs(delta) < 2) return;
    adjusts += 1;
    (container ?? window).scrollBy({ top: delta, behavior });
    if (adjusts >= MAX_ADJUSTS) stop();
  }

  // 分割表示は、useKeyboardFit が入れ物の高さを変えた（次の描画）後に合わせる
  function afterLayout(run: () => void) {
    if (!container) return run();
    requestAnimationFrame(() => requestAnimationFrame(run));
  }

  function onResize() {
    // キーボードの大きさが届いたら待たずに合わせる。Safari の動きはないので、なめらかに動かす
    afterLayout(() => adjust("smooth"));
    schedule();
  }

  function schedule() {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(
      () => afterLayout(() => adjust("smooth")),
      SETTLE_MS,
    );
  }

  const giveUpTimer = window.setTimeout(stop, GIVE_UP_MS);
  function stop() {
    window.clearTimeout(settleTimer);
    window.clearTimeout(giveUpTimer);
    viewport?.removeEventListener("resize", onResize);
    window.removeEventListener("touchstart", stop, true);
    if (cancelCurrent === stop) cancelCurrent = null;
    // キーボードが出なかった（外付けのキーボードなど）ときは、見込みで足した余白を外す
    if (viewport && !isScreenKeyboardOpen(viewport)) setHeadroom(0);
  }

  viewport.addEventListener("resize", onResize);
  window.addEventListener("touchstart", stop, { capture: true, passive: true });
  cancelCurrent = stop;
  if (isScreenKeyboardOpen(viewport)) {
    // キーボードがもう出ているとき（Enter で続けて足した・欄を行き来した）は、待たずに合わせる
    afterLayout(() => adjust(now ? "instant" : "smooth"));
  } else if (now) {
    target.scrollIntoView({ block: "nearest" });
  } else {
    // カーソルを置いた直後：前に出たキーボードの高さで、キーボードと一緒に上げ始める
    afterLayout(() => adjust("smooth", true));
  }
  return true;
}
