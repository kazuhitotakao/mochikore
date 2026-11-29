"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { trimLikeLaravel } from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import type { PackingListItem } from "@/types/api";
import { isNotFound, itemErrorField, itemErrorMessage } from "./itemErrors";
import { ItemNameField } from "./ItemNameField";
import { FIRST_LINE, ITEM_NAME_FIELD } from "./ItemRow";
import { MemoField } from "./MemoField";
import {
  ITEM_NAME_MAX_LENGTH,
  validateItemName,
  validateMemo,
} from "./validation";

// D-134：SC-07 の画面の下の空き（一覧の外）を押したときも、ここから追加欄を開く
export type AddItemRowHandle = {
  openFromTap: (event: MouseEvent<HTMLElement>) => void;
};

type Props = {
  ref?: Ref<AddItemRowHandle>;
  listId: number;
  onAdded: (item: PackingListItem) => void;
  // D-142（利用者の指示）：見える持ち物がないとき（0件・すべてチェック済みで隠している）は、追加欄を出したままにする。
  // 欄の外を押す・空のままEnter・Escでも閉じない。グループをたたんで見えないだけのときは含めない（呼び出し側が決める）
  pinned: boolean;
  // D-134：まとめ表示（SC-20）だけ、一覧の下の右端に置くもの（「よく使う項目から追加」、SC-07-5）。
  // SC-07 では画面の下の帯に置くので渡さない
  trailing?: ReactNode;
};

// D-134：欄外を押して離したときに、指がこれ以上動いていたらタップではなくスクロールなどと見なす
const TAP_SLOP_PX = 10;

// D-134：押した瞬間に、メニュー・スワイプで開いた行・入力中の欄が開いていたか。
// 開いていたら、空きを押してもそれを閉じるだけにして、追加欄は開かない（外を押して閉じる操作と取り違えない）
function somethingIsOpen(): boolean {
  const active = document.activeElement;
  if (
    (active instanceof HTMLInputElement && active.type === "text") ||
    active instanceof HTMLTextAreaElement
  ) {
    return true;
  }
  return (
    document.querySelector(
      '[data-swipe-layer], [data-menu-trigger][aria-expanded="true"]',
    ) !== null
  );
}

// F-05・SC-07-13：利用者の指示でD-73の下部固定を末尾の空行へ変え、Enterと欄外移動で保存する。
// D-134（利用者の指示）：持ち物の一覧を主役にするため、追加欄はふだん閉じ、iPhone のリマインダーのように
// 一覧の下の空いた所を押すと開く。ボタンなどの印は出さない。
// API-10・D-34・D-92、09_バリデーション13行Jメモ（V-08）と38〜45行Jメモ（C-01〜08）を確認。
// D-141：名前の欄の下に「メモを追加」の欄を出し、名前とメモを一緒に登録する（56行Jメモ V-33 を確認）。
// 2つの欄の間を移っても登録・閉じず、2つの欄の外へ移ったときだけ欄外の操作として扱う。
export function AddItemRow({ ref, listId, onAdded, pinned, trailing }: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  // D-124：まとめ表示（SC-20）では同じ画面に追加欄が複数並ぶので、ラベル・説明のIDを部品ごとに分ける
  const nameId = useId();
  const hintId = useId();
  const errorId = useId();
  const memoId = useId();
  const [open, setOpen] = useState(false);
  // D-142：見える持ち物がない間は、開いていなくても出す
  const shown = open || pinned;
  const groupRef = useRef<HTMLDivElement>(null);
  const memoRef = useRef<HTMLTextAreaElement | null>(null);
  const memoDraftRef = useRef("");
  const zoneRef = useRef<HTMLButtonElement>(null);
  const openAtPointerDown = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef("");
  const inFlight = useRef(false);
  const composing = useRef(false);
  const blurredWhileComposing = useRef(false);
  const pendingBlur = useRef<string | null>(null);
  const failedDraft = useRef<string | null>(null);
  const [name, setName] = useState("");
  const [memo, setMemo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // エラーを出す欄。null は欄に関係しないエラー（通信の失敗・件数の上限など）で、追加欄の下に出す
  const [errorField, setErrorField] = useState<"name" | "memo" | null>(null);
  // SC-07-13：入力している間だけ、名前を直すときと同じ入力欄の見た目にする
  const [focused, setFocused] = useState(false);
  const [memoFocused, setMemoFocused] = useState(false);

  useEffect(() => {
    // 欄外のタップをブラウザの標準フォーカス移動だけに任せず、onBlurでの保存につなぐ（iPhone はほかを押しても
    // カーソルを外さない）。D-141：名前の欄とメモの欄の間のタップは欄外にしない。
    // D-134：指を置いた瞬間ではなく、動かさずに離したときだけ欄外のタップと見なす。入力中に一覧をなぞって
    // スクロールしたときに閉じると、スクロールの途中で欄が縮みキーボードも下がって、表示の位置が飛ぶため
    let start: { pointerId: number; x: number; y: number } | null = null;
    function editorFocused(): HTMLElement | null {
      const active = document.activeElement;
      return (active === inputRef.current || active === memoRef.current) &&
        active instanceof HTMLElement
        ? active
        : null;
    }
    function rememberOutside(event: PointerEvent) {
      start =
        editorFocused() &&
        event.target instanceof Node &&
        !groupRef.current?.contains(event.target)
          ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
          : null;
    }
    function blurOnTap(event: PointerEvent) {
      if (!start || event.pointerId !== start.pointerId) return;
      const moved =
        Math.hypot(event.clientX - start.x, event.clientY - start.y) >
        TAP_SLOP_PX;
      start = null;
      if (!moved) editorFocused()?.blur();
    }
    // ブラウザがスクロールを始めたときは pointercancel が来る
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

  // D-134：メニューなどを閉じる処理（document の pointerdown）より先に、押した瞬間の状態を覚える。
  // window の受け取り（capture）は document より先に動く
  useEffect(() => {
    function remember() {
      openAtPointerDown.current = somethingIsOpen();
    }
    window.addEventListener("pointerdown", remember, true);
    return () => window.removeEventListener("pointerdown", remember, true);
  }, []);

  // D-134：空きを押したら、すぐ入力できるようにする。スマホでキーボードを出すには、押した操作の中で
  // フォーカスを移す必要があるので、入力欄を描いてから（flushSync）同じ処理の中でフォーカスする
  function openEditor() {
    flushSync(() => setOpen(true));
    inputRef.current?.focus();
  }

  // D-134：指・マウスで押したときは、ほかに開いていたものがあれば閉じるだけにする。
  // キーボード（Enter・スペース）で押したとき（detail が0）は、いつも開く
  function openFromTap(event: MouseEvent<HTMLElement>) {
    if (event.detail !== 0 && openAtPointerDown.current) return;
    openEditor();
  }

  useImperativeHandle(ref, () => ({ openFromTap }));

  // D-134：入力欄を閉じて空きに戻す。キーボード（Enter・Esc）で閉じたときだけ空きの押す所へカーソルを戻し、
  // 欄外を押して閉じたときは、押した先へ移ったフォーカスを奪わない
  function closeEditor(focusZone: boolean) {
    draftRef.current = "";
    memoDraftRef.current = "";
    failedDraft.current = null;
    setName("");
    setMemo("");
    setError(null);
    setFocused(false);
    setMemoFocused(false);
    // D-142：見える持ち物がない間は閉じずに出したままにする（入力を捨てるだけ）。キーボード（Enter・Esc）で
    // 閉じようとしたときは、指で操作する端末ではカーソルを外してキーボードを下げる。パソコンではカーソルを残す
    if (pinned) {
      const active = document.activeElement;
      const inEditor =
        active instanceof HTMLElement &&
        (groupRef.current?.contains(active) ?? false);
      if (
        inEditor &&
        focusZone &&
        window.matchMedia("(pointer: coarse)").matches
      ) {
        active.blur();
        setOpen(false);
      } else if (!inEditor) {
        setOpen(false);
      }
      // カーソルが欄に残るとき（パソコンの Enter・Esc）は開いた扱いのままにし、続けて足しても欄を消さない
      return;
    }
    // 指で操作する端末では、閉じたらカーソルを外すだけにする（キーボードを下げ、何もない空きに枠を出さない）
    if (!focusZone || window.matchMedia("(pointer: coarse)").matches) {
      setOpen(false);
      return;
    }
    flushSync(() => setOpen(false));
    zoneRef.current?.focus();
  }

  async function save(reason: "enter" | "blur") {
    if (composing.current) {
      if (reason === "blur") blurredWhileComposing.current = true;
      return;
    }
    if (inFlight.current) {
      if (reason === "blur")
        pendingBlur.current = `${draftRef.current}\u0000${memoDraftRef.current}`;
      return;
    }

    const submitted = draftRef.current;
    const submittedMemo = memoDraftRef.current;
    // 名前とメモの組で、同じ入力の送り直しかを見分ける
    const submittedKey = `${submitted}\u0000${submittedMemo}`;
    // 未入力の空行から離れただけでは、空の持ち物を送信しない。D-134：追加を終えたとみなして閉じる。
    // D-141：メモだけを書いたときは、書いたメモを黙って捨てないよう、閉じずに名前の必須エラーを出す
    if (
      reason === "blur" &&
      trimLikeLaravel(submitted) === "" &&
      trimLikeLaravel(submittedMemo) === ""
    ) {
      closeEditor(false);
      return;
    }
    // 通信失敗では保存済みか分からない場合もあるため、欄外へ移っただけで送り直さない（C-04）。
    if (reason === "blur" && failedDraft.current === submittedKey) return;

    const invalidName = validateItemName(submitted);
    const invalidMemo = validateMemo(submittedMemo);
    if (invalidName || invalidMemo) {
      failedDraft.current = submittedKey;
      setErrorField(invalidName ? "name" : "memo");
      setError(invalidName ?? invalidMemo ?? null);
      if (reason === "enter") inputRef.current?.focus();
      return;
    }

    // stateの反映前にEnterとblurが続いても、同じ入力を二重に送らない。
    inFlight.current = true;
    pendingBlur.current = null;
    setSubmitting(true);
    setError(null);
    let saved = false;

    try {
      const item = await clientApi<PackingListItem>(`/lists/${listId}/items`, {
        method: "POST",
        // 前後空白の削除・空欄→null・改行のそろえはLaravelに任せる（V-08・V-33・C-01・D-92）。
        // メモを書いていなければ送らない（API-10 は省略でメモなし）
        body: {
          name: submitted,
          ...(trimLikeLaravel(submittedMemo) !== "" && { memo: submittedMemo }),
        },
      });
      // 送信中に書き換えた次の入力は消さない。
      if (draftRef.current === submitted) {
        draftRef.current = "";
        setName("");
      }
      if (memoDraftRef.current === submittedMemo) {
        memoDraftRef.current = "";
        setMemo("");
      }
      failedDraft.current = null;
      onAdded(item);
      saved = true;
    } catch (failure) {
      failedDraft.current = submittedKey;
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      setErrorField(itemErrorField(failure));
      setError(itemErrorMessage(failure));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }

    const blurredDraft = pendingBlur.current;
    pendingBlur.current = null;
    if (!saved) return;

    if (document.activeElement === inputRef.current) {
      // 同じinputを残すのでキーボードを閉じず、増えた行の下でも入力位置が見えるようにする。
      requestAnimationFrame(() => {
        if (document.activeElement === inputRef.current) {
          inputRef.current?.scrollIntoView({ block: "nearest" });
        }
      });
    } else if (
      blurredDraft !== null &&
      `${draftRef.current}\u0000${memoDraftRef.current}` === blurredDraft
    ) {
      // 前の保存中に次の名前を書いて欄外へ移った場合も、失敗時は自動再送せず、成功後だけ保存する。
      void save("blur");
    } else if (draftRef.current === "" && memoDraftRef.current === "") {
      // D-134：入力して欄外を押したときは、保存できてから閉じる（失敗したら入力とエラーを残して開いたまま）
      closeEditor(false);
    }
  }

  // Enter（スマホの「改行」）で確定する。keydown で受け取れなかった改行（ItemNameField が止める）も同じ
  function handleEnter() {
    // D-134：空のままのEnterは、送らずに閉じる（V-08 の必須エラーは出さない）。保存中は閉じない。
    // D-141：メモを書いているときの空のEnterは閉じずに、名前の必須エラーを出す（save で確かめる）
    if (
      trimLikeLaravel(draftRef.current) === "" &&
      trimLikeLaravel(memoDraftRef.current) === "" &&
      !inFlight.current
    ) {
      closeEditor(true);
      return;
    }
    void save("enter");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    // 変換確定のEnter・変換を取り消すEscを、追加・閉じる操作として扱わない。formを使わず、暗黙のsubmitも起こさない。
    if (
      composing.current ||
      event.nativeEvent.isComposing ||
      event.nativeEvent.keyCode === 229
    ) {
      return;
    }
    event.preventDefault();
    // D-134：Escは送らずに閉じる（入力中の文字を捨てる）。保存中は閉じない
    if (event.key === "Escape") {
      if (!inFlight.current) closeEditor(true);
      return;
    }
    handleEnter();
  }

  // D-141：メモの欄の Enter は改行（登録しない）。Esc は名前の欄と同じく、送らずに閉じる（変換を取り消す Esc は除く）
  function handleMemoKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Escape") return;
    if (composing.current || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!inFlight.current) closeEditor(true);
  }

  // D-141：2つの欄の間を移ったときは、登録も閉じもしない
  function movedWithinEditor(event: FocusEvent<HTMLElement>): boolean {
    return (
      event.relatedTarget instanceof Node &&
      (groupRef.current?.contains(event.relatedTarget) ?? false)
    );
  }

  // 日本語の変換中に欄の外へ移ったら、変換を確定した後で欄外の操作として扱う（2つの欄で共通）
  function handleCompositionEnd() {
    composing.current = false;
    if (blurredWhileComposing.current) {
      blurredWhileComposing.current = false;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!(active instanceof Node && groupRef.current?.contains(active)))
          void save("blur");
      });
    }
  }

  // D-134：まとめ表示（SC-20）だけ、「よく使う項目から追加」を一覧のいちばん下の右端に置く。
  // 追加欄を開いても閉じても同じ場所に残す。ボタン（32px）の押せる範囲は上下に6pxずつ広がるので、
  // 上を6pxあけて、空き（押すと追加）と重ねない
  const bottomRow = trailing && (
    <div className="flex justify-end pt-1.5 pb-1">{trailing}</div>
  );

  if (!shown) {
    return (
      <div className="flex flex-col">
        {/* D-134（利用者の指示）：最後の持ち物の下に、何も描かない1行分の空きを必ず残し、押すと追加欄を開く。
            キーボード・読み上げでは「持ち物を追加」のボタンとして使え、カーソルが来たときだけ枠を出す */}
        <button
          ref={zoneRef}
          type="button"
          onClick={openFromTap}
          aria-label="持ち物を追加"
          className="block min-h-11 w-full cursor-text rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand dense:min-h-9 large:min-h-13"
        />
        {bottomRow}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div
        ref={groupRef}
        className="flex flex-col gap-1 border-b border-line-soft"
        role="group"
        aria-label="持ち物の追加"
      >
        <label htmlFor={nameId} className="sr-only">
          持ち物名
        </label>
        <p id={hintId} className="sr-only">
          Enter、または入力欄の外を押すと保存します。空のままEnterかEscで閉じます。メモは任意で、名前と一緒に保存します。
        </p>
        {/* SC-07-13（利用者の指示）：入力前も、ほかの持ち物の行と同じ高さ（「…」ボタンと同じ44px）にする */}
        {/* D-135：文字の大きさに合わせ、持ち物の行と同じ高さにする（小は36px、大は52px）。入力欄の文字は、iPhone で
          拡大されないよう小でも16pxのまま（入力前の案内の文字だけ14px）。大は18px */}
        {/* D-142：名前の欄は長い名前も折り返して縦に伸びるので、チェック欄は名前の1行目の高さにそろえる */}
        <div className="flex items-start gap-2">
          <span className={FIRST_LINE}>
            <input
              type="checkbox"
              disabled
              checked={false}
              aria-label="新しい持ち物（保存前）"
              className="size-5 shrink-0 large:size-6"
            />
          </span>
          <ItemNameField
            ref={inputRef}
            id={nameId}
            value={name}
            placeholder="持ち物を追加…"
            enterKeyHint="enter"
            aria-invalid={Boolean(error) && errorField === "name"}
            aria-busy={submitting}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
            maxChars={ITEM_NAME_MAX_LENGTH}
            onChange={(event) => {
              draftRef.current = event.target.value;
              setName(event.target.value);
              failedDraft.current = null;
              setError(null);
            }}
            onKeyDown={handleKeyDown}
            onEnterKey={handleEnter}
            onFocus={() => {
              setFocused(true);
              // D-142：出したままの追加欄でも、入力を始めたら開いた扱いにする（最初の1件を足して見える持ち物が
              // できても、続けて入力できるように）
              setOpen(true);
            }}
            onBlur={(event) => {
              setFocused(false);
              if (!movedWithinEditor(event)) void save("blur");
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              draftRef.current = event.currentTarget.value;
              setName(event.currentTarget.value);
              handleCompositionEnd();
            }}
            // SC-07-13（利用者の指示）：入力している間だけ、名前を直すときと同じ入力欄（白地と枠）にする。
            // ふだんは下線だけで、ほかの行と列をそろえる。エラーのときは赤い枠（aria-invalid）。
            // 入力前は行の高さいっぱい（44px、小は36px・大は52px）を押せるようにし、文字は上下の中央に置く。
            // 枠（36px）は上下の余白を足して同じ高さにするので、押しても行の高さは変わらない。
            // D-142：長い名前は折り返して、書いた分だけ縦に伸びる
            className={`scroll-mb-24 ${focused ? `${ITEM_NAME_FIELD} my-1 dense:my-0 large:my-1.5` : "min-w-0 flex-1 bg-transparent py-2.5 pr-2 outline-none placeholder:text-faint dense:py-1.5 dense:placeholder:text-sm large:py-3"}`}
          />
        </div>
        {/* D-145：文字数は欄の中の右端に出すので、欄の下には行を使わない（ItemNameField・MemoField）。
            名前の入力エラー（メモだけを書いたときの必須など）は、名前の欄のすぐ下に出す（利用者の指示） */}
        {error && errorField === "name" && (
          <p
            id={errorId}
            role="alert"
            className="pl-7 text-sm text-danger large:pl-8"
          >
            {error}
          </p>
        )}
        {/* D-141：名前の下に「メモを追加」。名前と左端をそろえ、入力している間だけ枠を出す（名前の欄と同じ）。
            Enter は改行で、登録は名前の欄の Enter か、2つの欄の外を押したとき */}
        <div className="pb-1.5 pl-7 large:pl-8">
          <label htmlFor={memoId} className="sr-only">
            メモ
          </label>
          <MemoField
            ref={memoRef}
            id={memoId}
            value={memo}
            placeholder="メモを追加"
            aria-invalid={Boolean(error) && errorField === "memo"}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              memoDraftRef.current = event.target.value;
              setMemo(event.target.value);
              failedDraft.current = null;
              setError(null);
            }}
            onKeyDown={handleMemoKeyDown}
            onFocus={() => {
              setMemoFocused(true);
              setOpen(true);
            }}
            onBlur={(event) => {
              setMemoFocused(false);
              if (!movedWithinEditor(event)) void save("blur");
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              memoDraftRef.current = event.currentTarget.value;
              setMemo(event.currentTarget.value);
              handleCompositionEnd();
            }}
            className={`scroll-mb-24 ${memoFocused ? "field min-h-9 px-2 py-1 large:min-h-10" : "min-h-8 bg-transparent py-1 pr-2 outline-none placeholder:text-sm placeholder:text-faint"}`}
          />
          {error && errorField === "memo" && (
            <p id={errorId} role="alert" className="mt-1 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
        {/* 欄に関係しないエラー（通信の失敗・件数の上限など）は追加欄の下に出す */}
        {error && !errorField && (
          <p id={errorId} role="alert" className="pl-7 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
      {bottomRow}
    </div>
  );
}
