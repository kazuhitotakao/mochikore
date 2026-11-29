"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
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
import { isNotFound, itemErrorMessage } from "./itemErrors";
import { ITEM_NAME_FIELD } from "./ItemRow";
import { validateItemName } from "./validation";

// D-134：SC-07 の画面の下の空き（一覧の外）を押したときも、ここから追加欄を開く
export type AddItemRowHandle = {
  openFromTap: (event: MouseEvent<HTMLElement>) => void;
};

type Props = {
  ref?: Ref<AddItemRowHandle>;
  listId: number;
  onAdded: (item: PackingListItem) => void;
  // D-134：持ち物が0件のリストを開いたときだけ、最初から追加欄を開いておく（開いたときの値だけを使う）
  defaultOpen: boolean;
  // D-134：まとめ表示（SC-20）だけ、一覧の下の右端に置くもの（「よく使う項目から追加」、SC-07-5）。
  // SC-07 では画面の下の帯に置くので渡さない
  trailing?: ReactNode;
};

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
export function AddItemRow({
  ref,
  listId,
  onAdded,
  defaultOpen,
  trailing,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  // D-124：まとめ表示（SC-20）では同じ画面に追加欄が複数並ぶので、ラベル・説明のIDを部品ごとに分ける
  const nameId = useId();
  const hintId = useId();
  const errorId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const zoneRef = useRef<HTMLButtonElement>(null);
  const openAtPointerDown = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef("");
  const inFlight = useRef(false);
  const composing = useRef(false);
  const blurredWhileComposing = useRef(false);
  const pendingBlur = useRef<string | null>(null);
  const failedDraft = useRef<string | null>(null);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // SC-07-13：入力している間だけ、名前を直すときと同じ入力欄の見た目にする
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    function blurOutside(event: PointerEvent) {
      const input = inputRef.current;
      // 欄外のタップをブラウザの標準フォーカス移動だけに任せず、onBlurでの保存につなぐ。
      if (
        input &&
        document.activeElement === input &&
        event.target instanceof Node &&
        !input.contains(event.target)
      ) {
        input.blur();
      }
    }
    document.addEventListener("pointerdown", blurOutside, true);
    return () => document.removeEventListener("pointerdown", blurOutside, true);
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
    failedDraft.current = null;
    setName("");
    setError(null);
    setFocused(false);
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
      if (reason === "blur") pendingBlur.current = draftRef.current;
      return;
    }

    const submitted = draftRef.current;
    // 未入力の空行から離れただけでは、空の持ち物を送信しない。D-134：追加を終えたとみなして閉じる
    if (reason === "blur" && trimLikeLaravel(submitted) === "") {
      closeEditor(false);
      return;
    }
    // 通信失敗では保存済みか分からない場合もあるため、欄外へ移っただけで送り直さない（C-04）。
    if (reason === "blur" && failedDraft.current === submitted) return;

    const invalid = validateItemName(submitted);
    if (invalid) {
      failedDraft.current = submitted;
      setError(invalid);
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
        // 前後空白の削除はLaravelに任せる（V-08・C-01・D-92）。
        body: { name: submitted },
      });
      // 送信中に書き換えた次の入力は消さない。
      if (draftRef.current === submitted) {
        draftRef.current = "";
        setName("");
      }
      failedDraft.current = null;
      onAdded(item);
      saved = true;
    } catch (failure) {
      failedDraft.current = submitted;
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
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
    } else if (blurredDraft !== null && draftRef.current === blurredDraft) {
      // 前の保存中に次の名前を書いて欄外へ移った場合も、失敗時は自動再送せず、成功後だけ保存する。
      void save("blur");
    } else if (draftRef.current === "") {
      // D-134：入力して欄外を押したときは、保存できてから閉じる（失敗したら入力とエラーを残して開いたまま）
      closeEditor(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
    // D-134：Escと、空のままのEnterは、送らずに閉じる（V-08 の必須エラーは出さない）。保存中は閉じない
    if (
      event.key === "Escape" ||
      (trimLikeLaravel(draftRef.current) === "" && !inFlight.current)
    ) {
      if (!inFlight.current) closeEditor(true);
      return;
    }
    void save("enter");
  }

  // D-134：まとめ表示（SC-20）だけ、「よく使う項目から追加」を一覧のいちばん下の右端に置く。
  // 追加欄を開いても閉じても同じ場所に残す。ボタン（32px）の押せる範囲は上下に6pxずつ広がるので、
  // 上を6pxあけて、空き（押すと追加）と重ねない
  const bottomRow = trailing && (
    <div className="flex justify-end pt-1.5 pb-1">{trailing}</div>
  );

  if (!open) {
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
        className="flex flex-col gap-1 border-b border-line-soft"
        role="group"
        aria-label="持ち物の追加"
      >
        <label htmlFor={nameId} className="sr-only">
          持ち物名
        </label>
        <p id={hintId} className="sr-only">
          Enter、または入力欄の外を押すと保存します。空のままEnterかEscで閉じます。
        </p>
        {/* SC-07-13（利用者の指示）：入力前も、ほかの持ち物の行と同じ高さ（「…」ボタンと同じ44px）にする */}
        {/* D-135：文字の大きさに合わせ、持ち物の行と同じ高さにする（小は36px、大は52px）。入力欄の文字は、iPhone で
          拡大されないよう小でも16pxのまま（入力前の案内の文字だけ14px）。大は18px */}
        <div className="flex min-h-11 items-center gap-2 dense:min-h-9 large:min-h-13">
          <input
            type="checkbox"
            disabled
            checked={false}
            aria-label="新しい持ち物（保存前）"
            className="size-5 shrink-0 large:size-6"
          />
          <input
            ref={inputRef}
            id={nameId}
            type="text"
            value={name}
            placeholder="持ち物を追加…"
            enterKeyHint="enter"
            aria-invalid={Boolean(error)}
            aria-busy={submitting}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
            onChange={(event) => {
              draftRef.current = event.target.value;
              setName(event.target.value);
              failedDraft.current = null;
              setError(null);
            }}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              void save("blur");
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              draftRef.current = event.currentTarget.value;
              setName(event.currentTarget.value);
              if (blurredWhileComposing.current) {
                blurredWhileComposing.current = false;
                queueMicrotask(() => {
                  if (document.activeElement !== inputRef.current)
                    void save("blur");
                });
              }
            }}
            // SC-07-13（利用者の指示）：入力している間だけ、名前を直すときと同じ入力欄（白地と枠）にする。
            // ふだんは下線だけで、ほかの行と列をそろえる。エラーのときは赤い枠（aria-invalid）。
            // 入力前は行の高さいっぱいを押せるようにする。枠（36px）は行（44px）に収まるので、押しても行の高さは変わらない
            className={`scroll-mb-24 text-base large:text-lg ${focused ? ITEM_NAME_FIELD : "min-h-11 min-w-0 flex-1 bg-transparent pr-2 outline-none placeholder:text-faint dense:min-h-9 dense:placeholder:text-sm large:min-h-13"}`}
          />
        </div>
        {error && (
          <p id={errorId} role="alert" className="pl-7 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
      {bottomRow}
    </div>
  );
}
