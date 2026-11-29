"use client";

import { GrowingTextarea, type GrowingTextareaProps } from "./GrowingTextarea";
import { MEMO_MAX_LENGTH } from "./validation";

/**
 * D-141：持ち物のメモの入力欄（SC-07-8 の編集・SC-07-13 の追加欄）。Enter は改行にし、
 * 書いた行の分だけ高さを伸ばす（GrowingTextarea）。
 * D-143：200文字を超える文字は入らない。文字数（1/100 の形）は、呼び出し側が名前の欄と共通の1行に出す。
 */
export function MemoField(props: GrowingTextareaProps) {
  // D-143：200文字を超える文字は入らない
  return <GrowingTextarea maxChars={MEMO_MAX_LENGTH} {...props} />;
}
