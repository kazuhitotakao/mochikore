"use client";

import type { ComponentProps } from "react";
import { COUNTER_WRAPPER, joinIds, useCharCounter } from "./CharCounter";
import { useCharLimit } from "./useCharLimit";

type Props = ComponentProps<"input"> & {
  // D-143：これを超える文字は入らない（コードポイントで数える、C-01）
  maxChars: number;
};

/**
 * D-143：文字数の上限がある1行の入力欄。上限を超える文字は入らない（変換中は確定したときに止める）。
 * D-145：上限の80%からは、入力中だけ欄の中の右端に文字数を出す。文字と重なるときだけ右を空ける（useCharCounter）。
 */
export function LimitedInput({
  maxChars,
  ref,
  value,
  className = "",
  "aria-describedby": describedBy,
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
  const count = useCharCounter({ value, max: maxChars, kind: "input" });

  return (
    <span className={COUNTER_WRAPPER}>
      <input
        {...props}
        {...limit}
        ref={(node) => {
          count.attachField(node);
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        value={value}
        aria-describedby={joinIds(describedBy, count.describedBy)}
        className={`w-full ${className}`}
      />
      {count.counter}
    </span>
  );
}

type TextareaProps = ComponentProps<"textarea"> & {
  // D-143：これを超える文字は入らない（コードポイントで数える、C-01）
  maxChars: number;
};

/**
 * D-143：文字数の上限がある複数行の入力欄（リストの説明文など）。上限を超える文字は入らない。
 * D-145：上限の80%からは、入力中だけ欄の中の右下に文字数を出し、その間は右を空ける（中が動く欄なので、どの行とも重ねない）。
 */
export function LimitedTextarea({
  maxChars,
  ref,
  value,
  className = "",
  "aria-describedby": describedBy,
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
  const count = useCharCounter({ value, max: maxChars, kind: "fixed" });

  return (
    <span className={COUNTER_WRAPPER}>
      <textarea
        {...props}
        {...limit}
        ref={(node) => {
          count.attachField(node);
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        value={value}
        aria-describedby={joinIds(describedBy, count.describedBy)}
        // 枠の下の文字（エラーなど）と行がそろうよう、包む要素の中でも block にする
        className={`block w-full ${className}`}
      />
      {count.counter}
    </span>
  );
}
