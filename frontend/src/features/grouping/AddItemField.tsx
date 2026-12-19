"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { trimLikeLaravel } from "@/features/auth/validation";
import { ItemNameField } from "@/features/lists/ItemNameField";
import {
  ITEM_NAME_MAX_LENGTH,
  validateItemName,
} from "@/features/lists/validation";
import {
  focusOnTapProps,
  focusWithoutReveal,
  keepAboveKeyboard,
} from "@/lib/keepAboveKeyboard";

// 欄外を押して離したときに、指がこれ以上動いていたらタップではなくスクロールなどと見なす（SC-07-13 と同じ）
const TAP_SLOP_PX = 10;

// 入力欄を開いたまま、下にある丸の「…」・未分類の「＋ 項目を追加」を押すと、押し始めにカーソルが外れて欄が閉じ、
// 押した所の位置がずれて押した操作が届かない。そこで、それらのボタンは押し始めにカーソルを動かさず（mousedown）、
// 欄外を押したときの処理（下の rememberOutside）も外の操作と見なさない。書いた分は押した処理の中で足して閉じる（commitOpenAddField）
const KEEPS_ADD_FIELD_ATTR = "data-keeps-add-field";
const ADD_FIELD_ATTR = "data-add-item-field";
export const keepAddFieldProps = {
  [KEEPS_ADD_FIELD_ATTR]: "",
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
};

// 開いている入力欄に書いた分を、欄外を押したときと同じく足して閉じる（onBlur）。
// カーソルが入力欄にないとき（キーボードで「…」を押したときなど）は、カーソルを動かさない
export function commitOpenAddField() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest(`[${ADD_FIELD_ATTR}]`)) {
    active.blur();
  }
}

// 開いている入力欄（1つだけ）にカーソルを戻す
export function focusOpenAddField() {
  document
    .querySelector<HTMLTextAreaElement>(`[${ADD_FIELD_ATTR}] textarea`)
    ?.focus();
}

type Props = {
  // 足す先の名前（読み上げに使う。未分類は「未分類」）
  target: string;
  // 足した名前（前後の空白を削ったもの）を下書きに入れる。入れられないときは理由の文を返す（安全上限、D-97）
  onAdd: (name: string) => string | null;
  onClose: () => void;
};

/**
 * D-183：グループ整理（SC-09）で、丸・未分類の項目の最後に出す入力欄。SC-07 の追加欄（SC-07-13、D-134）と同じく、
 * Enter で足して欄を空にし、続けて書ける。空のまま Enter・Esc・空のまま欄外で閉じ、書いて欄外へ移ったら足して閉じる。
 * 足した項目は下書きに入るだけで、「←」で戻るときにまとめて保存する（D-113）。メモはここでは書かない。
 * 入力条件・エラー文は追加（API-10）と同じ（V-08、09_バリデーション13行Jメモ）。
 */
export function AddItemField({ target, onAdd, onClose }: Props) {
  const hintId = useId();
  const errorId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef("");
  const composing = useRef(false);
  const blurredWhileComposing = useRef(false);
  // 入力エラーを出したままの同じ入力は、欄外へ移っただけで確かめ直さない（C-04）
  const failedDraft = useRef<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // スマホでキーボードを出すには、押した操作の中でカーソルを置く必要がある。開く側が flushSync で描くので、
  // 描いた直後（同じ処理の中）に置く。指の端末では Safari に画面を動かさせず、位置は keepAboveKeyboard が決める（onFocus）
  useLayoutEffect(() => {
    focusWithoutReveal(inputRef.current);
  }, []);

  // iPhone はほかを押してもカーソルを外さないので、欄の外を動かさずに押して離したら外す（SC-07-13 と同じ）
  useEffect(() => {
    let start: { pointerId: number; x: number; y: number } | null = null;
    function rememberOutside(event: PointerEvent) {
      start =
        document.activeElement === inputRef.current &&
        event.target instanceof Element &&
        !wrapperRef.current?.contains(event.target) &&
        !event.target.closest(`[${KEEPS_ADD_FIELD_ATTR}]`)
          ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
          : null;
    }
    function blurOnTap(event: PointerEvent) {
      if (!start || event.pointerId !== start.pointerId) return;
      const moved =
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        TAP_SLOP_PX;
      start = null;
      if (!moved && document.activeElement === inputRef.current) {
        inputRef.current?.blur();
      }
    }
    function forget() {
      start = null;
    }
    document.addEventListener("pointerdown", rememberOutside, true);
    document.addEventListener("pointerup", blurOnTap, true);
    document.addEventListener("pointercancel", forget, true);
    return () => {
      document.removeEventListener("pointerdown", rememberOutside, true);
      document.removeEventListener("pointerup", blurOnTap, true);
      document.removeEventListener("pointercancel", forget, true);
    };
  }, []);

  function submit(reason: "enter" | "blur") {
    if (composing.current) {
      if (reason === "blur") blurredWhileComposing.current = true;
      return;
    }
    const submitted = draftRef.current;
    // 空のままなら足さずに閉じる（V-08 の必須エラーは出さない、D-134 と同じ）
    if (trimLikeLaravel(submitted) === "") {
      onClose();
      return;
    }
    if (reason === "blur" && failedDraft.current === submitted) return;

    const invalid =
      validateItemName(submitted) ?? onAdd(trimLikeLaravel(submitted));
    if (invalid) {
      failedDraft.current = submitted;
      setError(invalid);
      if (reason === "enter") inputRef.current?.focus();
      return;
    }

    if (reason === "blur") {
      onClose();
      return;
    }
    // Enter は欄を空にして残し、続けて足せるようにする。増えた項目の下でも欄が見えるようにする
    draftRef.current = "";
    failedDraft.current = null;
    setName("");
    setError(null);
    requestAnimationFrame(() => {
      if (document.activeElement !== inputRef.current) return;
      if (!keepAboveKeyboard(wrapperRef.current, true)) {
        wrapperRef.current?.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    // 変換確定の Enter・変換を取り消す Esc は、足す・閉じる操作にしない
    if (
      composing.current ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    ) {
      return;
    }
    event.preventDefault();
    if (event.key === "Escape") {
      onClose();
      return;
    }
    submit("enter");
  }

  return (
    <div
      ref={wrapperRef}
      {...{ [ADD_FIELD_ATTR]: "" }}
      // 丸の長押し（並べ替え）を始めない（dragSensors）
      data-no-drag
      className="flex w-full flex-col gap-1"
    >
      <p id={hintId} className="sr-only">
        Enterで追加し、続けて入力できます。空のままEnterかEscで閉じます。「←」で戻るときに保存します。
      </p>
      {/* リストの内容（SC-07）の追加欄と同じく、ブラウザに自動入力が不要なことを伝える */}
      <ItemNameField
        {...focusOnTapProps}
        ref={inputRef}
        value={name}
        placeholder="項目名"
        autoComplete="off"
        enterKeyHint="enter"
        aria-label={`「${target}」に足す項目名`}
        aria-invalid={Boolean(error)}
        aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
        maxChars={ITEM_NAME_MAX_LENGTH}
        onChange={(event) => {
          draftRef.current = event.target.value;
          setName(event.target.value);
          failedDraft.current = null;
          setError(null);
        }}
        onKeyDown={handleKeyDown}
        onEnterKey={() => submit("enter")}
        onFocus={() => keepAboveKeyboard(wrapperRef.current)}
        onBlur={() => submit("blur")}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          draftRef.current = event.currentTarget.value;
          setName(event.currentTarget.value);
          // 変換中に欄の外へ移ったときは、確定した後で欄外の操作として扱う
          if (blurredWhileComposing.current) {
            blurredWhileComposing.current = false;
            queueMicrotask(() => {
              if (document.activeElement !== inputRef.current) submit("blur");
            });
          }
        }}
        // 丸の中は文字を選べない（select-none）ので、欄の中だけ選べるようにする
        className="field min-h-11 w-full px-3 py-2 select-text"
      />
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
