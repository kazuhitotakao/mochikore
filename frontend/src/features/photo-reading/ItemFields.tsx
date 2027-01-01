"use client";

import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { trimLikeLaravel } from "@/features/auth/validation";
import { ItemNameField } from "@/features/lists/ItemNameField";
import { ITEM_NAME_FIELD } from "@/features/lists/ItemRow";
import { MemoField } from "@/features/lists/MemoField";
import {
  ITEM_NAME_MAX_LENGTH,
  normalizeMemo,
  validateItemName,
  validateMemo,
} from "@/features/lists/validation";
import {
  focusOnTapProps,
  focusWithoutReveal,
  keepAboveKeyboard,
} from "@/lib/keepAboveKeyboard";
import type { PhotoReadingItem } from "@/types/api";

// 欄の外を押して離したときに、指がこれ以上動いていたらスクロール・並べ替えと見なす（SC-07-13 と同じ）
const TAP_SLOP_PX = 10;
// 離してから、押した操作（click）が届くのを待つ長さ。iPhone では離した後に少し遅れて届く
const CLICK_WAIT_MS = 400;
// 押すと何かが起きるもの。この上を押したときは、その操作が届くまで確定を待つ（押せないボタンには届かないので、待たない）
const PRESSABLE = "button:not(:disabled), a, input, textarea, label";

type Props = {
  // 直す前の名前とメモ。足す欄では省く
  initial?: PhotoReadingItem;
  // 開いたときにカーソルを置く欄
  initialFocus?: "name" | "memo";
  // 読み上げに使う欄の名前
  nameLabel: string;
  memoLabel: string;
  // 足す欄。名前の欄の Enter で確定した後も、空にした欄を残して続けて入力できる
  repeats?: boolean;
  // 確定した名前とメモ（前後の空白は除いたもの）。受け取れないときは理由を返す（欄を残し、名前の下に出す）
  onCommit: (item: PhotoReadingItem) => string | null;
  // 名前もメモも空のまま確定した
  onEmpty: () => void;
  // 欄を閉じる（確定した後・Esc で取りやめたとき）。byKeyboard は Enter・Esc で閉じたとき
  onClose: (byKeyboard: boolean) => void;
};

/**
 * SC-22-7・9：確認画面で項目の名前とメモを直す・足すときの2つの欄。形と確定のしかたは SC-07 と同じ
 * （直す欄は SC-07-8、足す欄は SC-07-13）。名前の欄の Enter か、2つの欄の外を押すと確定し、Esc で取りやめる。
 * メモの欄の Enter は改行。2つの欄の間を移っただけでは確定しない（D-141）。
 * 登録するまでは画面の中だけの変更なので、ここでは通信しない
 */
export function ItemFields({
  initial,
  initialFocus = "name",
  nameLabel,
  memoLabel,
  repeats = false,
  onCommit,
  onEmpty,
  onClose,
}: Props) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLTextAreaElement | null>(null);
  const memoRef = useRef<HTMLTextAreaElement | null>(null);
  const [name, setName] = useState(initial?.name ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [memoFocused, setMemoFocused] = useState(false);
  const [error, setError] = useState<{
    field: "name" | "memo";
    message: string;
  } | null>(null);
  const errorId = useId();
  // 変換を確定した直後は state がまだ変わっていないことがあるので、確定に使う文字は ref に持つ（SC-07-13 と同じ）
  const written = useRef({ name, memo });
  const composing = useRef(false);
  const leftWhileComposing = useRef(false);
  // 欄の外を押している間か。その間にカーソルが外れたら、確定を待たせる（下の useEffect）
  const pressedOutside = useRef(false);
  const commitWaiting = useRef(false);

  // スマホでキーボードを出すには、押した操作の中でカーソルを置く必要がある。開く側が flushSync で描くので、
  // 描いた直後（同じ処理の中）に置く。続きを書けるよう、カーソルは文の最後
  const focusOnOpen = useEffectEvent(() => {
    const field = initialFocus === "memo" ? memoRef.current : nameRef.current;
    focusWithoutReveal(field);
    field?.setSelectionRange(field.value.length, field.value.length);
  });
  useLayoutEffect(() => focusOnOpen(), []);

  // 2つの欄を、指の端末ではキーボードのすぐ上に、パソコンではスクロールする枠の中に見せる
  function reveal(now = false) {
    const wrapper = wrapperRef.current;
    if (!keepAboveKeyboard(wrapper, now)) {
      wrapper?.scrollIntoView({ block: "nearest" });
    }
  }

  function commit(by: "enter" | "leave") {
    if (composing.current) {
      if (by === "leave") leftWhileComposing.current = true;
      return;
    }
    // エラーを出している間は、ほかを押しただけでは確かめ直さない（C-04）
    if (by === "leave" && error) return;

    const item = {
      name: trimLikeLaravel(written.current.name),
      memo: normalizeMemo(written.current.memo),
    };
    if (item.name === "" && item.memo === null) {
      onEmpty();
      onClose(by === "enter");
      return;
    }
    const invalidName = validateItemName(written.current.name);
    if (invalidName) {
      setError({ field: "name", message: invalidName });
      return;
    }
    const invalidMemo = validateMemo(written.current.memo);
    if (invalidMemo) {
      setError({ field: "memo", message: invalidMemo });
      return;
    }
    const refused = onCommit(item);
    if (refused !== null) {
      setError({ field: "name", message: refused });
      return;
    }
    if (by === "leave" || !repeats) {
      onClose(by === "enter");
      return;
    }
    // 欄を空にして残し、続けて足せるようにする。増えた行の下でも欄が見えるようにする
    written.current = { name: "", memo: "" };
    setName("");
    setMemo("");
    setError(null);
    requestAnimationFrame(() => {
      if (wrapperRef.current?.contains(document.activeElement)) reveal(true);
    });
  }

  // 欄の外を押したときの確定。押し始めにカーソルが外れた時点で確定すると、欄が閉じて下の行がずれ、押した操作
  // （ほかの行の丸・「＋」など）が届かない。そこで、押した操作が届く直前まで待ってから確定する。
  // iPhone はほかを押してもカーソルを外さないので、動かさずに離したら外す（一覧をなぞったスクロールでは外さない）
  const commitOnLeave = useEffectEvent(() => commit("leave"));
  useEffect(() => {
    let press: {
      pointerId: number;
      x: number;
      y: number;
      onPressable: boolean;
    } | null = null;
    let timer = 0;

    function leaveFields() {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        wrapperRef.current?.contains(active)
      ) {
        active.blur();
      }
    }
    function commitIfWaiting() {
      window.clearTimeout(timer);
      press = null;
      pressedOutside.current = false;
      if (!commitWaiting.current) return;
      commitWaiting.current = false;
      commitOnLeave();
    }
    function handleDown(event: PointerEvent) {
      commitIfWaiting();
      const { target } = event;
      if (!(target instanceof Element)) return;
      if (wrapperRef.current?.contains(target)) return;
      press = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        onPressable: target.closest(PRESSABLE) !== null,
      };
      pressedOutside.current = true;
    }
    function handleUp(event: PointerEvent) {
      if (!press || event.pointerId !== press.pointerId) return;
      const tapped =
        Math.hypot(event.clientX - press.x, event.clientY - press.y) <=
        TAP_SLOP_PX;
      if (tapped && press.onPressable) {
        timer = window.setTimeout(commitIfWaiting, CLICK_WAIT_MS);
        return;
      }
      if (tapped) leaveFields();
      commitIfWaiting();
    }
    // React の処理より先に動く window で受け、確定した内容を描いてから、押した操作に渡す。
    // 読み上げの操作では押し始め（pointerdown）が届かないことがあるので、欄の外への click なら同じように確定する
    function handleClick({ target }: MouseEvent) {
      if (!(target instanceof Node) || wrapperRef.current?.contains(target))
        return;
      pressedOutside.current = true;
      leaveFields();
      flushSync(commitIfWaiting);
    }
    window.addEventListener("pointerdown", handleDown, true);
    window.addEventListener("pointerup", handleUp, true);
    window.addEventListener("pointercancel", commitIfWaiting, true);
    window.addEventListener("click", handleClick, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", handleDown, true);
      window.removeEventListener("pointerup", handleUp, true);
      window.removeEventListener("pointercancel", commitIfWaiting, true);
      window.removeEventListener("click", handleClick, true);
    };
  }, []);

  function handleBlur(event: FocusEvent<HTMLElement>) {
    const { relatedTarget } = event;
    if (
      relatedTarget instanceof Node &&
      wrapperRef.current?.contains(relatedTarget)
    )
      return;
    if (pressedOutside.current) commitWaiting.current = true;
    else commit("leave");
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>,
    field: "name" | "memo",
  ) {
    // 日本語の変換を確定する Enter・変換を取り消す Esc は、確定・取りやめにしない
    if (
      composing.current ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    )
      return;
    if (event.key === "Escape") {
      // ここで止めないと、ダイアログを閉じる Esc にもなる
      event.preventDefault();
      onClose(true);
    }
    if (event.key === "Enter" && field === "name") {
      event.preventDefault();
      if (!event.repeat) commit("enter");
    }
  }

  function write(field: "name" | "memo", value: string) {
    written.current = { ...written.current, [field]: value };
    if (field === "name") setName(value);
    else setMemo(value);
    setError(null);
  }

  function handleCompositionEnd(field: "name" | "memo", value: string) {
    composing.current = false;
    write(field, value);
    // 変換中に欄の外へ移ったときは、変換が確定した後で確定する
    if (!leftWhileComposing.current) return;
    leftWhileComposing.current = false;
    queueMicrotask(() => {
      if (!wrapperRef.current?.contains(document.activeElement)) {
        commit("leave");
      }
    });
  }

  const invalid = (field: "name" | "memo") => error?.field === field;
  const errorText = (field: "name" | "memo") =>
    invalid(field) && (
      <p id={errorId} role="alert" className="mt-1 text-sm text-danger">
        {error?.message}
      </p>
    );

  return (
    <div
      ref={wrapperRef}
      // 欄の間の余白からも、行の長押し（並べ替え）を始めない
      data-no-drag
      onFocus={() => reveal()}
      onBlur={handleBlur}
      // 名前の欄は1行目の高さの中央に置き、左の丸・右の「…」とそろえる（ItemRow と同じ余白）
      className="min-w-0 flex-1 pt-1 pb-2 xsmall:pt-0 large:pt-1.5 xlarge:pt-2.5"
    >
      <ItemNameField
        {...focusOnTapProps}
        ref={nameRef}
        value={name}
        maxChars={ITEM_NAME_MAX_LENGTH}
        placeholder={repeats ? "項目名" : undefined}
        autoComplete="off"
        enterKeyHint="enter"
        aria-label={nameLabel}
        aria-invalid={invalid("name")}
        aria-describedby={invalid("name") ? errorId : undefined}
        onChange={(event) => write("name", event.target.value)}
        onKeyDown={(event) => handleKeyDown(event, "name")}
        onEnterKey={() => commit("enter")}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(event) =>
          handleCompositionEnd("name", event.currentTarget.value)
        }
        className={`pointer-coarse:scroll-mb-2 ${ITEM_NAME_FIELD}`}
      />
      {errorText("name")}
      <MemoField
        {...focusOnTapProps}
        ref={memoRef}
        value={memo}
        placeholder="メモを追加"
        autoComplete="off"
        aria-label={memoLabel}
        aria-invalid={invalid("memo")}
        aria-describedby={invalid("memo") ? errorId : undefined}
        onChange={(event) => write("memo", event.target.value)}
        onKeyDown={(event) => handleKeyDown(event, "memo")}
        onFocus={() => setMemoFocused(true)}
        onBlur={() => setMemoFocused(false)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(event) =>
          handleCompositionEnd("memo", event.currentTarget.value)
        }
        // D-141：空で入力していない間は「メモを追加」だけを出す。枠が出ても文字の位置と高さは変えない（ItemRow と同じ）
        className={`mt-1 min-h-9 px-2 py-1 pointer-coarse:scroll-mb-2 large:min-h-10 ${memoFocused || memo !== "" || invalid("memo") ? "field" : "rounded-[0.625rem] border-[1.5px] border-transparent bg-transparent outline-none placeholder:text-sm placeholder:text-faint"}`}
      />
      {errorText("memo")}
    </div>
  );
}
