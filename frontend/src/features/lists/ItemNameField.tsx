"use client";

import { useEffect, useRef, type ChangeEvent } from "react";
import { GrowingTextarea, type GrowingTextareaProps } from "./GrowingTextarea";

type Props = GrowingTextareaProps & {
  // Enter（スマホの「改行」）で確定するとき。keydown で受け取れなかった Enter（Android の一部の入力など）も、
  // 改行を入れずにここへ渡す
  onEnterKey: () => void;
};

// V-08：名前に入れられない改行・タブ（画面の features/lists/validation.ts と Laravel と同じ文字）
const LINE_BREAK_OR_TAB = /[\t\n\x0b\x0c\r\x85\u2028\u2029]/u;
const LINE_BREAKS_OR_TABS = /[\t\n\x0b\x0c\r\x85\u2028\u2029]+/gu;

/**
 * D-142：持ち物の名前の欄（SC-07-8 の編集・SC-07-13 の追加欄）。長い名前も折り返して全部見え、書いた分だけ縦に伸びる。
 * 名前は改行できない（V-08）ので、Enter は確定に使い、貼り付けた改行・タブは空白に置き換える。
 */
export function ItemNameField({ ref, onEnterKey, onChange, ...props }: Props) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const onEnter = useRef(onEnterKey);
  useEffect(() => {
    onEnter.current = onEnterKey;
  });

  // keydown の Enter は呼び出し側が止めて確定する。そこで止まらずに改行が入ろうとしたときだけ、ここで止めて確定する
  useEffect(() => {
    const field = own.current;
    if (!field) return;
    function stopLineBreak(event: InputEvent) {
      if (
        event.inputType !== "insertLineBreak" &&
        event.inputType !== "insertParagraph"
      ) {
        return;
      }
      event.preventDefault();
      if (!event.isComposing) onEnter.current();
    }
    field.addEventListener("beforeinput", stopLineBreak);
    return () => field.removeEventListener("beforeinput", stopLineBreak);
  }, []);

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const value = event.target.value;
    if (LINE_BREAK_OR_TAB.test(value)) {
      event.target.value = value.replace(LINE_BREAKS_OR_TABS, " ");
    }
    onChange?.(event);
  }

  return (
    <GrowingTextarea
      {...props}
      ref={(node) => {
        own.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      onChange={handleChange}
    />
  );
}
