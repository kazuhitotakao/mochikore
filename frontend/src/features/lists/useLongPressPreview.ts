"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { TOUCH_TOLERANCE_PX } from "@/components/dragSensors";

// D-222（利用者が案から選んだ）：指で押したまま動かさずにこれだけたつと、中身のプレビューを出す。
// 手動で並べ替えでは0.3秒（D-179）で持ち上がるので、その後に指を動かせば今までどおり並べ替えになる。
// D-226（利用者の指示）：0.5秒では早いので遅くした
const PREVIEW_HOLD_MS = 700;
// D-226：押したまま動かさずにこれだけたったら、中身を読み始める（指の長押しの0.3秒、D-179）。
// スクロール・押すだけでは読まず、プレビューを出すまでに届くようにする
const PREVIEW_LOAD_MS = 300;
// プレビューを出した後に、指をこれだけ動かしたら閉じて並べ替えを続ける（手動で並べ替えのとき。iPhone のホーム画面と同じ）
const PREVIEW_MOVE_PX = 10;
// 指を離した後に届くクリックを、プレビューの外・中を押した操作として受け取らない時間
const RELEASE_CLICK_MS = 400;

// 長押しで開く指の動き。opened は、プレビューを出したか（出した後の動きは左スワイプに渡さない）
type HoldGesture<T> = {
  pointerId: number;
  x: number;
  y: number;
  timer: number;
  // D-226：中身を読み始める時計と、読み始めた読み込み
  loadTimer: number;
  load: T | null;
  opened: boolean;
};

/**
 * D-222：プレビューを出したときに指はまだ画面に触れているので、離したときのクリックが
 * プレビューの外（閉じる）や中（開く）に当たらないよう、離して少したつまで止める
 */
function blockClicksUntilRelease() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true });
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    window.removeEventListener("click", stop, { capture: true });
  };
  const release = () => {
    window.removeEventListener("pointerup", release, { capture: true });
    window.removeEventListener("pointercancel", release, { capture: true });
    window.setTimeout(remove, RELEASE_CLICK_MS);
  };
  window.addEventListener("pointerup", release, { capture: true });
  window.addEventListener("pointercancel", release, { capture: true });
  // 離したことが届かなかったときも、いつまでもクリックを止めたままにしない
  window.setTimeout(remove, 10_000);
}

type Options<T> = {
  // 指の動きを受けるカードの要素。プレビューを出した後の指の動きで、後ろの一覧をスクロールさせない
  container: RefObject<HTMLElement | null>;
  // 中身の読み込みを始める（D-226）。出す前に読み始め、出すときに同じものを渡す
  load: () => T;
  // 「手動で並べ替え」のとき。出した後に指を動かしたら閉じて、持ち上げたカードをそのまま動かす
  sortable: boolean;
};

/**
 * SC-05 のカードを指で長押ししたときの中身のプレビュー（D-222・D-226。まとめ表示のカードも D-234）。
 * preview は出しているプレビューの読み込み（load の返した値）で、出していなければ null。
 * カードの onPointerDown などから startHold・trackHold・releaseHold を呼ぶ。マウスでは出さない
 */
export function useLongPressPreview<T>({
  container,
  load,
  sortable,
}: Options<T>) {
  const [preview, setPreview] = useState<T | null>(null);
  const hold = useRef<HoldGesture<T> | null>(null);
  // 最後にカードを押したのが指か。指の長押しで出る端末のメニュー（Android のリンクのメニュー）を止めるのに使う
  const lastPointerTouch = useRef(false);

  // D-222：プレビューを出した後の指の動きで、後ろの一覧をスクロールしない
  // （手動で並べ替えでカードを動かしている間は、dnd-kit が止めている）
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    function handleTouchMove(event: TouchEvent) {
      if (hold.current?.opened && event.cancelable) event.preventDefault();
    }
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    return () => element.removeEventListener("touchmove", handleTouchMove);
  }, [container]);

  // 長押しの途中ならやめる。出したプレビューはそのまま残す
  function releaseHold() {
    const current = hold.current;
    if (current && !current.opened) {
      window.clearTimeout(current.timer);
      window.clearTimeout(current.loadTimer);
    }
    hold.current = null;
  }

  // D-222：指で押したら、動かさずに PREVIEW_HOLD_MS たったときにプレビューを出す。
  // blocked（左に引いたボタンを出している・「…」やダイアログを出している）の間は出さない
  function startHold(event: ReactPointerEvent<HTMLElement>, blocked: boolean) {
    lastPointerTouch.current = event.pointerType === "touch";
    releaseHold();
    if (event.pointerType !== "touch" || blocked) return;
    const gesture: HoldGesture<T> = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: 0,
      loadTimer: 0,
      load: null,
      opened: false,
    };
    gesture.loadTimer = window.setTimeout(() => {
      if (hold.current === gesture) gesture.load = load();
    }, PREVIEW_LOAD_MS);
    gesture.timer = window.setTimeout(() => {
      if (hold.current !== gesture) return;
      gesture.opened = true;
      blockClicksUntilRelease();
      setPreview(gesture.load ?? load());
    }, PREVIEW_HOLD_MS);
    hold.current = gesture;
  }

  // 指の動きを見て、長押しをやめる・出したプレビューを閉じる。true のときは左スワイプに渡さない
  function trackHold(event: ReactPointerEvent<HTMLElement>): boolean {
    const current = hold.current;
    if (!current || current.pointerId !== event.pointerId) return false;
    const distance = Math.hypot(
      event.clientX - current.x,
      event.clientY - current.y,
    );
    if (!current.opened) {
      // 動かしたら長押しではない（スクロール・左スワイプ・並べ替え）
      if (distance > TOUCH_TOLERANCE_PX) releaseHold();
      return false;
    }
    // 手動で並べ替えでは、出した後に指を動かしたら閉じて、持ち上げたカードをそのまま動かす
    if (sortable && distance > PREVIEW_MOVE_PX) setPreview(null);
    return true;
  }

  // D-222：指の長押しは中身のプレビューに使うので、端末のメニュー（Android のリンクのメニュー）は出さない
  function preventTouchMenu(event: ReactMouseEvent<HTMLElement>) {
    if (lastPointerTouch.current) event.preventDefault();
  }

  return {
    preview,
    closePreview: () => setPreview(null),
    startHold,
    trackHold,
    releaseHold,
    preventTouchMenu,
  };
}
