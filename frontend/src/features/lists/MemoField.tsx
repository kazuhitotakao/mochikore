"use client";

import { useLayoutEffect, useRef, type ComponentProps, type Ref } from "react";
import { RemainingCount } from "./ListForm";
import {
  MEMO_COUNT_THRESHOLD,
  MEMO_MAX_LENGTH,
  memoLength,
} from "./validation";

type Props = Omit<ComponentProps<"textarea">, "ref" | "value" | "rows"> & {
  ref?: Ref<HTMLTextAreaElement | null>;
  value: string;
};

/**
 * D-141：持ち物のメモの入力欄（SC-07-8 の編集・SC-07-13 の追加欄）。Enter は改行にし、
 * 書いた行の分だけ高さを伸ばす（1行から始め、空のときは追加・編集の邪魔にならない高さにする）。
 * 文字数は欄で切らず、残りが少なくなったら下の案内で知らせる（MemoRemaining、SC-06 の説明文と同じ）。
 */
export function MemoField({ ref, value, className = "", ...props }: Props) {
  const own = useRef<HTMLTextAreaElement | null>(null);

  // 入力のたびと見た目（枠の有無）が変わったときに、中身の高さに合わせる。枠の太さ（offsetHeight と clientHeight の差）も足す
  useLayoutEffect(() => {
    const field = own.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }, [value, className]);

  return (
    <textarea
      {...props}
      ref={(node) => {
        own.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      rows={1}
      value={value}
      // iPhone で拡大されないよう、文字の大きさ「小」でも16px（D-135）
      className={`block w-full resize-none overflow-hidden text-base large:text-lg ${className}`}
    />
  );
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
