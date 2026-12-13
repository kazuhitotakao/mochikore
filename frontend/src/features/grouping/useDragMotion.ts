import { useLayoutEffect, useRef } from "react";
import {
  MOTION_ANIMATION_ID,
  MOTION_ATTR,
  motionShift,
  type Point,
} from "./chipPlacement";

// D-227：項目を整理（SC-09）で項目を動かしている間と離した直後に、位置の変わった欄・項目を、前に見えていた位置から
// なめらかに動かす（描き直した後の位置を測り、差の分だけずらしてから戻す。FLIP）。
// 置く位置の判定は動き終わった後の位置で行う（chipPlacement の settledRect）ので、見た目だけが追いつく
const MOTION_MS = 200;
const MOTION_EASING = "cubic-bezier(0.2, 0, 0, 1)";
// これより小さいずれは動かさない
const MIN_SHIFT_PX = 0.5;

// 動き終わった後の位置（ページの座標。自動のスクロールでは変わらない）と、中に入っている欄の名前
type Spot = Point & { parent: string | null };

const NO_SHIFT: Point = { x: 0, y: 0 };

function parentOf(element: HTMLElement): HTMLElement | null {
  return (
    element.parentElement?.closest<HTMLElement>(`[${MOTION_ATTR}]`) ?? null
  );
}

function stopMotion(element: HTMLElement) {
  for (const animation of element.getAnimations()) {
    if (animation.id === MOTION_ANIMATION_ID) animation.cancel();
  }
}

/**
 * itemDragging は、項目を動かしているか。動かし始めた描き直しで位置を覚え、そこから離した直後の描き直しまで、
 * 描き直すたびに位置の変わったものを動かす。動かすのは MOTION_ATTR を付けたもの（欄と、その中の項目）だけ。
 * 動きを減らす設定の端末では動かさない。
 */
export function useDragMotion(itemDragging: boolean) {
  const spots = useRef<Map<string, Spot> | null>(null);

  useLayoutEffect(() => {
    if (!itemDragging && spots.current === null) return;

    const elements = [
      ...document.querySelectorAll<HTMLElement>(`[${MOTION_ATTR}]`),
    ];
    const keyOf = (element: HTMLElement) =>
      element.getAttribute(MOTION_ATTR) ?? "";
    const byKey = new Map(elements.map((element) => [keyOf(element), element]));
    // 前の動きが途中なら、そのずれ（描き直す前から続いている）
    const shifts = new Map(
      elements.map((element) => [element, motionShift(element)]),
    );
    const ownShift = (element: HTMLElement | null | undefined): Point => {
      if (!element) return NO_SHIFT;
      const total = shifts.get(element) ?? NO_SHIFT;
      const above = parentOf(element);
      const upper = above ? (shifts.get(above) ?? NO_SHIFT) : NO_SHIFT;
      return { x: total.x - upper.x, y: total.y - upper.y };
    };

    const next = new Map<string, Spot>();
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      const shift = shifts.get(element) ?? NO_SHIFT;
      const parent = parentOf(element);
      next.set(keyOf(element), {
        x: rect.left - shift.x + window.scrollX,
        y: rect.top - shift.y + window.scrollY,
        parent: parent ? keyOf(parent) : null,
      });
    }

    const before = spots.current;
    // 離した直後の描き直しまで動かしたら、次からは覚えない
    spots.current = itemDragging ? next : null;
    if (
      before === null ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    // 欄を先に動かし、中の項目は欄の動きを差し引いた分だけ動かす（欄と一緒に動くだけの項目は、項目としては動かさない）
    const starts = new Map<string, Point>();
    const ordered = [
      ...elements.filter((element) => parentOf(element) === null),
      ...elements.filter((element) => parentOf(element) !== null),
    ];
    for (const element of ordered) {
      const key = keyOf(element);
      const now = next.get(key);
      const was = before.get(key);
      if (!now) continue;
      const parentStart = now.parent
        ? (starts.get(now.parent) ?? NO_SHIFT)
        : NO_SHIFT;
      let start = NO_SHIFT;
      if (was) {
        // 描き直す直前に見えていた位置 = 前の位置 + 続いていた動きのずれ（自分の分と、前に入っていた欄の分）
        const own = ownShift(element);
        const formerParent = was.parent ? byKey.get(was.parent) : undefined;
        const upper = formerParent
          ? (shifts.get(formerParent) ?? NO_SHIFT)
          : NO_SHIFT;
        start = {
          x: was.x + own.x + upper.x - now.x - parentStart.x,
          y: was.y + own.y + upper.y - now.y - parentStart.y,
        };
      }
      starts.set(key, start);
      stopMotion(element);
      if (
        Math.abs(start.x) < MIN_SHIFT_PX &&
        Math.abs(start.y) < MIN_SHIFT_PX
      ) {
        continue;
      }
      element.animate(
        [
          { transform: `translate(${start.x}px, ${start.y}px)` },
          { transform: "none" },
        ],
        { duration: MOTION_MS, easing: MOTION_EASING, id: MOTION_ANIMATION_ID },
      );
    }
  });
}
