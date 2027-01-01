"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { LimitedInput } from "@/components/LimitedInput";
import { ITEM_NAME_MAX_LENGTH } from "./validation";

type Props = {
  label: string;
  name: string;
  // 文字の太さ・大きさ
  className?: string;
  validate?: (value: string) => string | undefined;
  onCommit: (value: string) => void;
};

/**
 * 登録する前に直す一覧（PreviewList）の名前の入力欄。Enter・欄外で確定し、Esc はダイアログが取りやめにする。
 * validate があれば確定の前に確かめ、だめなら欄のすぐ下にエラーを出して入力を続ける（SC-07 のグループ名と同じ）
 */
export function RenameField({
  label,
  name,
  className = "",
  validate,
  onCommit,
}: Props) {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  // SC-07 と同じく、名前を押したらその場で入力欄にする。スマホでキーボードを出すため、押した操作の中で描き（PreviewList の
  // startEditing）、描いた直後にカーソルを置く。続きを書けるよう、カーソルは文の最後
  useLayoutEffect(() => {
    const input = field.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }, []);

  function commit() {
    const invalid = validate?.(value);
    if (invalid) {
      setError(invalid);
      return;
    }
    onCommit(value);
  }

  return (
    <>
      <LimitedInput
        ref={field}
        aria-label={label}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        value={value}
        maxChars={ITEM_NAME_MAX_LENGTH}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          // 日本語の変換を確定する Enter では確定しない（Safari は変換が終わった後に届くので、229 でも見分ける）
          if (
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        // エラーを出している間は、ほかを押しただけでは確定し直さない（SC-07 と同じ）
        onBlur={() => {
          if (error === null) commit();
        }}
        // 行の高さ（44px）に収め、入力欄にしても行の高さを変えない（SC-07 の ITEM_NAME_FIELD と同じ寸法）
        className={`field min-h-9 min-w-0 px-2 py-[4.5px] ${className}`}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}
