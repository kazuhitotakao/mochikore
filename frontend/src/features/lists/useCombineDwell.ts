"use client";

import type { DragMoveEvent } from "@dnd-kit/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { combineTargetOf } from "./itemSorting";

// D-152（利用者の指示）：項目を未分類の項目の真ん中に重ねてから、グループにする相手にするまで待つ長さ
export const COMBINE_DWELL_MS = 500;

/**
 * D-111・D-152：重ねてグループにする相手。行の真ん中に重ねてから0.5秒たつまでは相手にしない（通り過ぎただけで
 * グループにならないように）。待つ間は印を出さず、周りの行も動かさない。その間に離したら並べ替えとして扱う。
 * リストの内容（SC-07）とまとめて追加のプレビュー（SC-07-26）で同じものを使う（D-168）。
 * 離したときに読むので、相手は ref（combineTargetRef）にも持つ
 */
export function useCombineDwell() {
  const [combineTargetId, setCombineTargetId] = useState<number | null>(null);
  const combineTargetRef = useRef<number | null>(null);
  const dwell = useRef<{ id: number; timer: number } | null>(null);

  const setTarget = useCallback((id: number | null) => {
    combineTargetRef.current = id;
    setCombineTargetId(id);
  }, []);

  const cancelDwell = useCallback(() => {
    if (dwell.current) window.clearTimeout(dwell.current.timer);
    dwell.current = null;
  }, []);

  // 画面を離れたときに、待っている間の時計を残さない
  useEffect(() => cancelDwell, [cancelDwell]);

  const handleDragMove = useCallback(
    ({ collisions }: DragMoveEvent) => {
      const hovered = combineTargetOf(collisions);
      // 同じ項目に重ねたまま（相手にした後・待っている間）なら何もしない。外れたら待つのをやめる
      if (
        hovered !== null &&
        (hovered === combineTargetRef.current || hovered === dwell.current?.id)
      )
        return;
      cancelDwell();
      if (combineTargetRef.current !== null) setTarget(null);
      if (hovered === null) return;
      dwell.current = {
        id: hovered,
        timer: window.setTimeout(() => {
          dwell.current = null;
          setTarget(hovered);
        }, COMBINE_DWELL_MS),
      };
    },
    [cancelDwell, setTarget],
  );

  // 離した・やめたときに、相手と待っている時計を消す
  const resetCombineTarget = useCallback(() => {
    cancelDwell();
    setTarget(null);
  }, [cancelDwell, setTarget]);

  return {
    combineTargetId,
    combineTargetRef,
    handleDragMove,
    resetCombineTarget,
  };
}
