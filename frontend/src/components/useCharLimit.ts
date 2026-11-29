"use client";

import { useRef, type ChangeEvent, type CompositionEvent } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement;

type Handlers<T extends Field> = {
  onChange?: (event: ChangeEvent<T>) => void;
  onCompositionStart?: (event: CompositionEvent<T>) => void;
  onCompositionEnd?: (event: CompositionEvent<T>) => void;
};

/**
 * C-01：文字数はコードポイントで数える（絵文字1つは1文字）。上限を超える分を後ろから削る。
 */
export function limitText(value: string, max: number): string {
  const chars = [...value];
  return chars.length > max ? chars.slice(0, max).join("") : value;
}

// 変換を確定した後に削った値を、React の onChange にも届ける（値の setter を通してから input を送る）
function setFieldValue(field: Field, value: string) {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * D-143（利用者の指示）：上限を超える文字は入らないようにする。日本語の変換中は切らず（変換の途中で切ると
 * 文字が崩れるため）、確定したときに上限で止める。貼り付けた文も上限で切る。
 * 入力欄の maxLength は UTF-16 で数えて絵文字を多く数えるので使わない（C-01）。
 */
export function useCharLimit<T extends Field>(
  max: number | undefined,
  { onChange, onCompositionStart, onCompositionEnd }: Handlers<T>,
): Handlers<T> {
  const composing = useRef(false);
  if (max === undefined) {
    return { onChange, onCompositionStart, onCompositionEnd };
  }

  return {
    onChange(event) {
      const native = event.nativeEvent as InputEvent;
      if (!composing.current && !native.isComposing) {
        const limited = limitText(event.target.value, max);
        if (limited !== event.target.value) event.target.value = limited;
      }
      onChange?.(event);
    },
    onCompositionStart(event) {
      composing.current = true;
      onCompositionStart?.(event);
    },
    onCompositionEnd(event) {
      composing.current = false;
      onCompositionEnd?.(event);
      const field = event.currentTarget;
      const limited = limitText(field.value, max);
      if (limited !== field.value) setFieldValue(field, limited);
    },
  };
}
