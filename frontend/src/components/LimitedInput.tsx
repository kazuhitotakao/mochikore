"use client";

import type { ComponentProps } from "react";
import { useCharLimit } from "./useCharLimit";

type Props = ComponentProps<"input"> & {
  // D-143：これを超える文字は入らない（コードポイントで数える、C-01）
  maxChars: number;
};

/**
 * D-143：文字数の上限がある1行の入力欄。上限を超える文字は入らない（変換中は確定したときに止める）。
 */
export function LimitedInput({
  maxChars,
  onChange,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: Props) {
  const limit = useCharLimit<HTMLInputElement>(maxChars, {
    onChange,
    onCompositionStart,
    onCompositionEnd,
  });

  return <input {...props} {...limit} />;
}

type TextareaProps = ComponentProps<"textarea"> & {
  // D-143：これを超える文字は入らない（コードポイントで数える、C-01）
  maxChars: number;
};

/**
 * D-143：文字数の上限がある複数行の入力欄（リストの説明文など）。上限を超える文字は入らない。
 */
export function LimitedTextarea({
  maxChars,
  onChange,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: TextareaProps) {
  const limit = useCharLimit<HTMLTextAreaElement>(maxChars, {
    onChange,
    onCompositionStart,
    onCompositionEnd,
  });

  return <textarea {...props} {...limit} />;
}
