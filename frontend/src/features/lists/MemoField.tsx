"use client";

import { GrowingTextarea, type GrowingTextareaProps } from "./GrowingTextarea";
import { RemainingCount } from "./ListForm";
import {
  MEMO_COUNT_THRESHOLD,
  MEMO_MAX_LENGTH,
  memoLength,
} from "./validation";

/**
 * D-141：持ち物のメモの入力欄（SC-07-8 の編集・SC-07-13 の追加欄）。Enter は改行にし、
 * 書いた行の分だけ高さを伸ばす（GrowingTextarea）。
 * 文字数は欄で切らず、残りが少なくなったら下の案内で知らせる（MemoRemaining、SC-06 の説明文と同じ）。
 */
export function MemoField(props: GrowingTextareaProps) {
  return <GrowingTextarea {...props} />;
}

/**
 * D-141：残り20文字を切ったときだけ、メモの欄の下に「残りn文字」（超えたら「n文字多くなっています」）を出す。
 * 文字数はコードポイントで数え、Laravel と同じく前後の空白を除き、改行をLFにそろえた後で数える（C-01・V-33）。
 */
export function MemoRemaining({ id, value }: { id: string; value: string }) {
  const length = memoLength(value);
  if (MEMO_MAX_LENGTH - length >= MEMO_COUNT_THRESHOLD) return null;

  return <RemainingCount id={id} max={MEMO_MAX_LENGTH} length={length} />;
}
