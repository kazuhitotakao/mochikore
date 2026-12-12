"use client";

import {
  defaultAnimateLayoutChanges,
  type AnimateLayoutChanges,
} from "@dnd-kit/sortable";
import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

// dnd-kit の並べ替え（同じグループの中で周りの行がずれる動き）と同じ速さ・動き方にする
const SLIDE_MS = 200;
const SLIDE_EASING = "ease";

/**
 * まとめて追加のプレビュー（SC-07-26）で、行を動かしている間に別のグループ（未分類も）へ入って並びが変わったとき、
 * 位置が変わった行・見出し・「未分類」の字を、元の位置から滑らせて動かす（跳ばせない）。
 * 境目を越えた瞬間に「未分類」の字や下の行が一気に45px跳び、ガタガタに見えたため（利用者の報告）。
 *
 * 対象は container の中の data-slide-key を付けた要素。描くたびに、transform を除いた位置（offsetTop を container まで足す）を
 * 覚えておき、動かしている間に layoutKey（並びの中身）が変わったら、変わった分だけ元の位置から滑らせる。
 * dnd-kit が付ける transform（並べ替えのずれ）には足し合わせる（composite: "add"）ので、取り合わない。
 * container は位置の基準にするので position: relative にしておく。
 * 返す関数（slideNextChange）を呼ぶと、離した後の次の並びの変化も1回だけ滑らせる。
 */
export function useSlideOnRegroup(
  container: RefObject<HTMLElement | null>,
  sorting: boolean,
  layoutKey: unknown,
) {
  const tops = useRef(new Map<string, number>());
  const lastKey = useRef(layoutKey);
  // 離した後の次の並びの変化も滑らせるか（slideNextChange）。入っているのは、滑らせない要素の data-slide-key
  const afterDrop = useRef<string | null>(null);

  // 並びの中身が変わったかを描いた後に比べるので、毎回の描画の後に動かす
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const changed = lastKey.current !== layoutKey;
    lastKey.current = layoutKey;
    const skipKey = changed ? afterDrop.current : null;
    if (changed || sorting) afterDrop.current = null;
    const animate =
      (sorting || skipKey !== null) &&
      changed &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, number>();
    root
      .querySelectorAll<HTMLElement>("[data-slide-key]")
      .forEach((element) => {
        const key = element.dataset.slideKey;
        const top = layoutTop(element, root);
        if (key === undefined || top === null) return;
        next.set(key, top);
        const before = tops.current.get(key);
        if (!animate || before === undefined || key === skipKey) return;
        const shift = before - top;
        if (Math.abs(shift) < 1) return;
        element.animate(
          [
            { transform: `translateY(${shift}px)` },
            { transform: "translateY(0)" },
          ],
          { duration: SLIDE_MS, easing: SLIDE_EASING, composite: "add" },
        );
      });
    tops.current = next;
  });

  // 離したときに並びを変える操作（入った時点の移しより先に、項目のない未分類の上で離して未分類へ移す）が、変える直前に呼ぶ。
  // 離した後の次の並びの変化を1回だけ滑らせる。skipKey は離した行（dnd-kit が浮かせた行を収まる場所へ動かすので、滑らせない）。
  // 同じ区切りの中の並べ替えでは呼ばない（ずれていた行は transform で先にその位置にあり、滑らせると戻ってから動く）
  return useCallback((skipKey: string) => {
    afterDrop.current = skipKey;
  }, []);
}

// transform を除いた、container の中での上端の位置。offsetTop は transform（並べ替えのずれ・滑らせている途中）にも
// スクロールにも左右されない
function layoutTop(element: HTMLElement, root: HTMLElement): number | null {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node && node !== root) {
    top += node.offsetTop;
    node = node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
  }
  return node === root ? top : null;
}

/**
 * 行（useSortable）に渡す animateLayoutChanges。動かしている間は useSlideOnRegroup が滑らせるので、
 * dnd-kit が同じ行を滑らせて二重にならないよう止める。離した後は dnd-kit の既定のまま
 */
export const animateLayoutChangesAfterDrop: AnimateLayoutChanges = (args) =>
  !args.isSorting && defaultAnimateLayoutChanges(args);
