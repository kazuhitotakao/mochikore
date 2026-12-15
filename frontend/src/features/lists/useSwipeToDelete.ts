"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { TOUCH_DELAY_MS, TOUCH_TOLERANCE_PX } from "@/components/dragSensors";

// D-190：左に引いたときに右端に並べるボタン1つの幅。アイコンと短い言葉（4文字まで）が1行に入る幅。
// 利用者の指示で、引く量を減らしても全部のボタンが見えるよう 64px から詰めた
export const SWIPE_ACTION_WIDTH = 52;
// D-238：ボタンが行に入らないときに狭める下限。押せる幅（44px、D-73）は保つ
const MIN_SWIPE_ACTION_WIDTH = 44;
// D-238：狭めるときも、引いた行の中身をこれだけ残して見せる（行が引かれていると分かるように）
const MIN_ROW_VISIBLE = 12;
// D-190：行の中身とボタンの間のすき間。中身の角丸とボタンの角が接して境目が分かりにくくならないよう、離して置く
export const SWIPE_GAP = 6;
// 閉じた行をこれだけ左へ引いて離せば開いて止まる（開いた行は、これだけ右へ戻せば閉じる）。
// ボタンを並べた幅の半分まで引かなくても、短く引けば全部のボタンを見せる（利用者の指示）
const OPEN_PX = 40;
// 横か縦かを決めるまでに動かす距離
const DIRECTION_PX = 10;
// ボタンを並べた先の残りの幅のこの割合より長く引いて離すと、ボタンを押さずに右端の操作（削除など）をする
// （D-105 は行の幅の半分だった。D-190 でボタンが増えると半分ではボタンの幅に届かないので、ボタンの先から数える）
const LONG_PULL_RATIO = 0.4;
// スワイプの直後に届くクリックを、チェックや名前の編集として受け取らない時間
const SUPPRESS_CLICK_MS = 400;

/** D-190：長く引いたとみなす距離。ボタンを並べた幅を超え、残りの幅の LONG_PULL_RATIO まで引いたところ */
function longPullDistance(width: number, actionsWidth: number): number {
  return actionsWidth + Math.max(0, width - actionsWidth) * LONG_PULL_RATIO;
}

/**
 * D-238：左に引いたときのボタン1つの幅。並べたボタンが行の幅に入らないとき（自分のリストのカードで6つ、幅320px など）だけ、
 * 44px までの間で狭める。行の幅を測る前（rowWidth が null）は今までの幅にする
 */
export function fittedSwipeActionWidth(
  count: number,
  rowWidth: number | null,
): number {
  if (rowWidth === null || count === 0) return SWIPE_ACTION_WIDTH;
  const room = Math.floor((rowWidth - SWIPE_GAP - MIN_ROW_VISIBLE) / count);
  return Math.max(MIN_SWIPE_ACTION_WIDTH, Math.min(SWIPE_ACTION_WIDTH, room));
}

type Gesture = {
  x: number;
  y: number;
  time: number;
  // 押し始めたときのずれ（開いていた行は、ボタンを並べた幅とすき間の分だけ左）
  base: number;
  mode: "pending" | "swipe" | "none";
  // ドラッグが始まる前（0.3秒以内、D-179）に5pxを超えて動いたか
  movedEarly: boolean;
};

type Options = {
  // 行全体（右端のボタンと中身を囲む要素）。幅と「行の外を押したか」を測るのに使う。
  // 呼び出す側で作って渡し、返す値には入れない（描画中に使う値と ref を分けるため）
  container: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  // 右端に並べるボタンを合わせた幅（ボタンの数 × SWIPE_ACTION_WIDTH）。開いて止まったときは、すき間（SWIPE_GAP）を足した分だけずらす
  actionsWidth: number;
  // 0.3秒押してから動かすと並べ替えが始まる画面か（D-03・D-179）。並べ替えのない自分のリスト一覧（SC-05）は false にし、
  // 押してから少し間をおいて引いても横に動かせるようにする（D-120）
  dragOnHold?: boolean;
  // この行が開いている行か。開けるのは1行だけなので、親が持つ
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 長く引いて離したとき。右端の操作（削除・リストから抜ける）をする
  onLongPull: () => void;
};

// 名前を入力している間は、文字の選択・カーソル移動に使うので横に引かない
function startsOnTextInput(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input:not([type="checkbox"]), textarea') !== null
  );
}

/**
 * D-105（利用者の指示）：スマホで行を左にスワイプすると、右端に赤い「削除」を出す。
 * 長く引いて離したときは、ボタンを押さずに削除する。指（touch）のときだけ受け付け、パソコンは「…」から操作する。
 * D-190（利用者の指示）：指の端末では「…」の操作をすべて右端のボタンにして並べるので、開く幅はボタンの数で決める。
 * 並べ替えのある画面では、ドラッグ（0.3秒押してから動かす、D-03・D-179）と取り合わないよう、0.3秒以内に動き始めた横の動きだけをスワイプにする。
 * 縦の動きは画面のスクロールに任せる。
 */
export function useSwipeToDelete({
  container,
  disabled,
  actionsWidth,
  dragOnHold = true,
  open,
  onOpenChange,
  onLongPull,
}: Options) {
  const gesture = useRef<Gesture | null>(null);
  const latestOffset = useRef(0);
  const suppressClick = useRef(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  // D-190：今離すと右端の操作をするところまで引いているか。右端のボタンだけを広げて知らせる（SwipeDeleteLayer）
  const [longPull, setLongPull] = useState(false);
  const isOpen = open && !disabled;
  const openWidth = actionsWidth + SWIPE_GAP;
  const offset = dragOffset ?? (isOpen ? -openWidth : 0);

  // 開いている間に行の外を押したら閉じる
  useEffect(() => {
    if (!isOpen) return;
    function handlePointerDown(event: globalThis.PointerEvent) {
      const element = container.current;
      if (element && !element.contains(event.target as Node)) {
        // 04-13：閉じて戻ってくる行（左端のチェック欄・名前）に、この指のクリックが当たることがある。
        // 閉じるだけにして、チェック・名前の編集にしない
        suppressClick.current = true;
        window.setTimeout(() => {
          suppressClick.current = false;
        }, SUPPRESS_CLICK_MS);
        onOpenChange(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [container, isOpen, onOpenChange]);

  function end(released: boolean) {
    const current = gesture.current;
    gesture.current = null;
    if (!current || current.mode !== "swipe") return;

    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, SUPPRESS_CLICK_MS);
    setDragOffset(null);
    setLongPull(false);
    // 画面のスクロールなどで取り消されたときは、元の開閉のまま戻す
    if (!released) return;

    const width = container.current?.offsetWidth ?? 0;
    const value = latestOffset.current;
    if (width > 0 && value <= -longPullDistance(width, openWidth)) {
      onOpenChange(false);
      onLongPull();
      return;
    }
    onOpenChange(
      current.base === 0 ? value <= -OPEN_PX : value < current.base + OPEN_PX,
    );
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.pointerType !== "touch" || disabled) return;
      if (startsOnTextInput(event.target)) return;
      gesture.current = {
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        base: isOpen ? -openWidth : 0,
        mode: "pending",
        movedEarly: false,
      };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const current = gesture.current;
      if (!current || current.mode === "none") return;
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;

      if (current.mode === "pending") {
        const distance = Math.hypot(dx, dy);
        if (!current.movedEarly) {
          if (distance < TOUCH_TOLERANCE_PX) return;
          // 0.3秒動かさずに押していたら、並べ替えのドラッグが始まっているので横に引かない
          if (dragOnHold && event.timeStamp - current.time >= TOUCH_DELAY_MS) {
            current.mode = "none";
            return;
          }
          current.movedEarly = true;
        }
        if (distance < DIRECTION_PX) return;
        if (Math.abs(dx) <= Math.abs(dy)) {
          current.mode = "none";
          return;
        }
        current.mode = "swipe";
        event.currentTarget.setPointerCapture(event.pointerId);
        // ほかに開いている行があれば閉じる
        onOpenChange(true);
      }

      const width = container.current?.offsetWidth ?? 0;
      const next = Math.min(0, Math.max(-width, current.base + dx));
      latestOffset.current = next;
      setDragOffset(next);
      setLongPull(width > 0 && next <= -longPullDistance(width, openWidth));
    },
    onPointerUp() {
      end(true);
    },
    onPointerCancel() {
      end(false);
    },
    // スワイプの直後のクリックと、開いている行を押したときは、チェック・名前の編集にしないで閉じるだけにする
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (suppressClick.current || isOpen) {
        suppressClick.current = false;
        event.preventDefault();
        event.stopPropagation();
        if (isOpen) onOpenChange(false);
      }
    },
  };

  return { offset, swiping: dragOffset !== null, longPull, isOpen, handlers };
}
