"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type Ref,
} from "react";
import {
  COUNTER_WRAPPER,
  joinIds,
  useCharCounter,
} from "@/components/CharCounter";
import { useCharLimit } from "@/components/useCharLimit";

export type GrowingTextareaProps = Omit<
  ComponentProps<"textarea">,
  "ref" | "value" | "rows"
> & {
  ref?: Ref<HTMLTextAreaElement | null>;
  value: string;
  // D-143：これを超える文字は入らない（コードポイントで数える、C-01）。省くと切らない
  maxChars?: number;
};

// 中身の高さに合わせる。枠の太さ（offsetHeight と clientHeight の差）も足す
function fitHeight(field: HTMLTextAreaElement | null) {
  if (!field) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
}

/**
 * D-141・D-142：書いた行の分だけ高さが伸びる入力欄（1行から始める）。持ち物のメモの欄と名前の欄で使う。
 * 長い文も折り返して全部見えるようにする（1行の欄だと、スマホでは横に流れて見えなくなるため）。
 */
export function GrowingTextarea({
  ref,
  value,
  maxChars,
  className = "",
  "aria-describedby": describedBy,
  onChange,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: GrowingTextareaProps) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const limit = useCharLimit<HTMLTextAreaElement>(maxChars, {
    onChange,
    onCompositionStart,
    onCompositionEnd,
  });
  // D-145：上限があれば、上限の80%から入力中だけ欄の中の右下に文字数を出す。最後の行の右に空きがなければ右を空ける
  const count = useCharCounter({ value, max: maxChars, kind: "growing" });

  // 入力のたびと、見た目（枠の有無・余白）が変わったとき
  useLayoutEffect(() => fitHeight(own.current), [value, className]);

  // 画面を回した・幅が変わったときも、折り返しが変わるので合わせ直す
  useEffect(() => {
    const field = own.current;
    if (!field || typeof ResizeObserver === "undefined") return;
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      fitHeight(field);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);

  const textarea = (
    <textarea
      {...props}
      {...limit}
      ref={(node) => {
        own.current = node;
        count.attachField(node);
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      rows={1}
      value={value}
      aria-describedby={joinIds(describedBy, count.describedBy)}
      // iPhone で拡大されないよう、16pxより小さくしない。文字の大きさ「中」は18px、「大」は20px（D-135・D-153）
      className={`block w-full resize-none overflow-hidden text-base large:text-lg xlarge:text-xl ${className}`}
    />
  );
  if (maxChars === undefined) return textarea;

  return (
    <span className={COUNTER_WRAPPER}>
      {textarea}
      {count.counter}
    </span>
  );
}
