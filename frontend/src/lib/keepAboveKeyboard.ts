import type { TouchEvent } from "react";
// 一時的な確認用（2026-11-30）。原因が分かったら、debugLog の呼び出しごと消す
import { debugLog, keyboardDebugEnabled } from "./keyboardDebug";
import {
  expectedVisibleHeight,
  fullViewportHeight,
  isScreenKeyboardOpen,
  rectsFollowVisibleAreaHere,
} from "./screenKeyboard";

// 入力中の範囲の下端とキーボードの間に空ける幅
const GAP_PX = 8;
// 動かした後・キーボードの高さが変わった後、この間たったら届いたかを確かめる（なめらかな動きが終わった後）
const SETTLE_MS = 400;
// キーボードが出るのを待つ長さ。これを過ぎても出なければ終わる（外付けのキーボードなど）
const GIVE_UP_MS = 1500;
// 1回の入力で動かす回数の上限（キーボードの高さが段階的に変わる・動かしても届かなかったときのやり直しの分）
const MAX_ADJUSTS = 6;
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
 * スクリプトでスクロールできる範囲をキーボードの分だけ広げないブラウザでは、リストが短いとき・一番下の追加欄で、
 * 上げきれずに欄がキーボードの下に残る。キーボードの高さ（と空ける幅）だけ body の下に余白（padding）を足して
 * 上げられるようにし、キーボードを閉じたら外す。
 * iPhone には足さない（実機の記録で確かめた。見えている範囲がページの終わりまで動くので要らない。足すと、余白が
 * 見えている範囲より高くなり、中身を全部画面の外へ送れてしまう。利用者の報告：どこまでも下へスクロールできる）。
 */
function setHeadroom(px: number) {
  if (px === headroomPx) return;
  debugLog("pad", { px });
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
 * - now が false（カーソルを置いた直後）：前にキーボードが出ていたときの見えている高さが分かっていれば、すぐその高さで合わせ始める
 *   （キーボードと一緒に上がる）。キーボードの大きさが届いたら、隠れる分だけなめらかに合わせ直す。
 * - now が true（Enter で続けて足した後）：今すぐ合わせる。キーボードが出ていなければ（外付けのキーボード）、欄が見える所まで動かす。
 * - キーボードがもう出ているときは、どちらも待たずに合わせる。
 * 画面は上げるだけで、下げない（利用者の指示。上がってから下がると、カクついて見える）。もともと見えていた欄では
 * 動かさない。指で画面に触れたら止める。
 * 動かした後は、届いたかを確かめる（すぐ動かしたときは2コマ後、なめらかに動かしたときは動き終わってから）。届いていなければ
 * ブラウザに任せ（scrollIntoView）、それでも動かなければ動かし方を変えてやり直す。
 * 届かないからといって下の余白は足さない（足すと、入力中にどこまでも下へスクロールできてしまう、利用者の報告）。
 * カーソルがその範囲にある間は、キーボードの高さが変わるたびに合わせる（日本語の変換候補が出て高くなったときなど）。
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
  let adjusts = 0;
  let settleTimer = 0;
  let confirmFrame = 0;
  let stopped = false;
  // 前に動かしたときの、足りなかった量と動かし方。動かしても近づかなかった回数
  let last: { delta: number; behavior: ScrollBehavior } | null = null;
  let stalls = 0;
  debugLog("keep", {
    now,
    open: isScreenKeyboardOpen(viewport),
    exp: expectedVisibleHeight(),
    split: container !== null,
    tB: target.getBoundingClientRect().bottom,
  });

  // predict：キーボードがまだ出ていないとき、前に出た高さで見込んで合わせる
  // confirming：動かした後の確かめ。前より近づいていなければ、動かせていないと見る
  function adjust(
    behavior: ScrollBehavior,
    predict = false,
    confirming = false,
  ) {
    if (stopped) return;
    if (!target?.isConnected || !viewport) return stop();
    const open = isScreenKeyboardOpen(viewport);
    const expected = expectedVisibleHeight();
    if (!open && !(predict && expected > 0)) return;
    const visibleHeight = open ? viewport.height : expected;
    // getBoundingClientRect と同じ座標で、見えている範囲の上端を決める（iPhone では offsetTop を足さない）
    const followsVisible = rectsFollowVisibleAreaHere(viewport);
    if (!container && !followsVisible) {
      setHeadroom(fullViewportHeight() - visibleHeight + GAP_PX);
    }
    let visibleTop = followsVisible ? 0 : viewport.offsetTop;
    let visibleBottom = visibleTop + visibleHeight;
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
    debugLog("adj", {
      beh: behavior,
      conf: confirming,
      pred: predict,
      open,
      d: delta,
      tT: rect.top,
      tB: rect.bottom,
      vT: visibleTop,
      vB: visibleBottom,
      vis: followsVisible,
      lastD: last?.delta,
      n: adjusts,
    });
    // 上げるだけにする。合っている（上げなくてよい）ときも、キーボードの高さが後から変わったときに直せるよう、
    // カーソルがある間は聞き続ける
    if (delta < 2) {
      last = null;
      stalls = 0;
      return;
    }
    const stalled = confirming && last !== null && delta > last.delta - 2;
    stalls = stalled ? stalls + 1 : 0;
    adjusts += 1;
    // 動かなかったら、まずブラウザに任せる（scrollIntoView。実機の記録で、iPhone でも見えている範囲の下端に合うと
    // 確かめた）。空ける幅は scroll-margin で渡す。それでも動かなければ、動かし方を変えてやり直す（すぐ ⇔ なめらか）
    if (stalls === 1 && !container) {
      const margin = target.style.scrollMarginBottom;
      target.style.scrollMarginBottom = `${GAP_PX}px`;
      debugLog("native");
      target.scrollIntoView({ block: "nearest" });
      target.style.scrollMarginBottom = margin;
      last = { delta, behavior: "instant" };
      if (adjusts >= MAX_ADJUSTS) return stop();
      confirmLater("instant");
      return;
    }
    const retry: ScrollBehavior =
      stalled && last
        ? last.behavior === "instant"
          ? "smooth"
          : "instant"
        : behavior;
    last = { delta, behavior: retry };
    debugLog("scrollBy", { top: delta, beh: retry, stalled });
    (container ?? window).scrollBy({ top: delta, behavior: retry });
    // 動かした結果が、いつ・どう数値に出るかを見る
    if (keyboardDebugEnabled()) {
      debugLog("after0");
      requestAnimationFrame(() => {
        debugLog("after1f");
        requestAnimationFrame(() => debugLog("after2f"));
      });
      window.setTimeout(() => debugLog("after150"), 150);
      window.setTimeout(() => debugLog("after600"), 600);
    }
    if (adjusts >= MAX_ADJUSTS) return stop();
    confirmLater(retry);
  }

  // 動かした後に、届いたかを確かめる
  function confirmLater(behavior: ScrollBehavior) {
    if (stopped) return;
    cancelAnimationFrame(confirmFrame);
    window.clearTimeout(settleTimer);
    if (behavior === "instant") {
      confirmFrame = requestAnimationFrame(() => {
        confirmFrame = requestAnimationFrame(() =>
          adjust("instant", false, true),
        );
      });
    }
    settleTimer = window.setTimeout(
      () => afterLayout(() => adjust("smooth", false, true)),
      SETTLE_MS,
    );
  }

  // 分割表示は、useKeyboardFit が入れ物の高さを変えた（次の描画）後に合わせる
  function afterLayout(run: () => void) {
    if (!container) return run();
    requestAnimationFrame(() => requestAnimationFrame(run));
  }

  function onResize() {
    // キーボードの大きさが届いたら待たずに合わせる。Safari の動きはないので、なめらかに動かす
    afterLayout(() => adjust("smooth"));
    confirmLater("smooth");
  }

  // カーソルがこの範囲から出たら終わる（名前の欄とメモの欄の間を移っただけなら続ける）
  function onFocusOut() {
    window.setTimeout(() => {
      if (!target?.contains(document.activeElement)) stop();
    }, 0);
  }

  // キーボードが出なかった（外付けのキーボードなど）ときは終わる。出ていれば、カーソルがある間は続ける
  const giveUpTimer = window.setTimeout(() => {
    if (viewport && !isScreenKeyboardOpen(viewport)) stop();
  }, GIVE_UP_MS);
  function stop() {
    if (stopped) return;
    stopped = true;
    debugLog("stop", { n: adjusts });
    cancelAnimationFrame(confirmFrame);
    window.clearTimeout(settleTimer);
    window.clearTimeout(giveUpTimer);
    viewport?.removeEventListener("resize", onResize);
    target?.removeEventListener("focusout", onFocusOut);
    window.removeEventListener("touchstart", stop, true);
    if (cancelCurrent === stop) cancelCurrent = null;
    // キーボードが出なかった（外付けのキーボードなど）ときは、見込みで足した余白を外す
    if (viewport && !isScreenKeyboardOpen(viewport)) setHeadroom(0);
  }

  viewport.addEventListener("resize", onResize);
  target.addEventListener("focusout", onFocusOut);
  window.addEventListener("touchstart", stop, { capture: true, passive: true });
  cancelCurrent = stop;
  if (isScreenKeyboardOpen(viewport)) {
    // キーボードがもう出ているとき（Enter で続けて足した・欄を行き来した）は、待たずに合わせる。
    // 合っていて動かさなかったときも、行が増えるのが遅れたときに直せるよう、後で確かめる
    const behavior = now ? "instant" : "smooth";
    const run = () => {
      adjust(behavior);
      confirmLater(behavior);
    };
    // Enter で続けて足したとき（now）は、キーボードも入れ物の高さも変わらないので、分割表示でも同じコマで合わせる。
    // 2コマ待つと、増えた行に押されて追加欄が隠れた画面が出てから動くので、パパッと見える（利用者の報告。
    // Safari には、カーソルのある欄をその場に保つ仕組み（scroll anchoring）がない）
    if (now) run();
    else afterLayout(run);
  } else if (now) {
    target.scrollIntoView({ block: "nearest" });
  } else {
    // カーソルを置いた直後：前にキーボードが出ていたときの見えている高さで、キーボードと一緒に上げ始める
    afterLayout(() => adjust("smooth", true));
  }
  return true;
}
