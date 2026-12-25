"use client";

import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import {
  focusOnTapProps,
  focusWithoutReveal,
  keepAboveKeyboard,
} from "@/lib/keepAboveKeyboard";
import { rectsFollowVisibleAreaHere } from "@/lib/screenKeyboard";
import { trimLikeLaravel } from "@/features/auth/validation";
import { ItemNameField } from "./ItemNameField";
import { FIRST_LINE, ITEM_NAME_FIELD } from "./ItemRow";
import { MemoField } from "./MemoField";
import { hasSeveralRows } from "./pasteText";
import { PurchaseSuggestionList } from "./PurchaseSuggestionList";
import type { PurchaseReturn, PurchaseSuggestion } from "./purchaseSuggestions";
import {
  addUnsavedItem,
  discardUnsavedItem,
  retryUnsavedItem,
  type AdditionAnchor,
  type InlineAddition,
  type UnsavedItem,
} from "./unsavedItems";
import { UnsavedItemRow } from "./UnsavedItemRow";
import {
  ITEM_NAME_MAX_LENGTH,
  validateItemName,
  validateMemo,
} from "./validation";

// D-134：SC-07 の画面の下の空き（一覧の外）を押したときも、ここから追加欄を開く。
// D-154：SC-07 の右下の「＋」と、まとめ表示（SC-20）のリストの見出しの「＋」からも開く
export type AddItemRowHandle = {
  openFromTap: (event: MouseEvent<HTMLElement>) => void;
  openFromButton: (event: MouseEvent<HTMLElement>) => void;
  focusEditor: () => void;
  // D-161：「まとめて追加」のダイアログを閉じた後。insert を渡したら（「分けずに1件として貼る」）追加欄に貼る
  finishPaste: (insert?: string) => void;
};

type Props = {
  ref?: Ref<AddItemRowHandle>;
  listId: number;
  pendingRows?: UnsavedItem[];
  inline?: InlineAddition & {
    onAdvance: (anchor: AdditionAnchor) => void;
    onClose: (restoreFocus: boolean) => void;
  };
  // D-142（利用者の指示）：見える持ち物がないとき（0件・すべてチェック済みで隠している）は、追加欄を出したままにする。
  // 欄の外を押す・空のままEnter・Escでも閉じない。グループをたたんで見えないだけのときは含めない（呼び出し側が決める）
  pinned: boolean;
  // D-134：まとめ表示（SC-20）だけ、一覧の下の右端に置くもの（「よく使う項目」と、D-252 の「非表示」、SC-07-5）。
  // SC-07 では画面の下の帯に置くので渡さない。まとめ表示の分割表示では、渡しても出さない（D-233）
  trailing?: ReactNode;
  // D-252：分割表示でも trailing の行を出す（「非表示」は帯に置かず、各リストの下に残すため）。
  // 「よく使う項目」は trailing の中で分割表示の間だけ隠す（呼び出し側）
  trailingInSplit?: boolean;
  // D-161：名前の欄に2行以上を貼り付けたとき。貼り付けは止め、呼び出し側が「まとめて追加」のダイアログを開く
  onPasteLines?: (text: string) => void;
  // D-277：買い物のリストだけ。名前を打っている間、合うこのリストの項目を入力欄の上に出す。
  // 候補を押したときだけ、その項目のチェックを外して戻す（onReturn）。Enter・欄外での確定は、今までどおり新しい項目を足す
  purchases?: {
    suggest: (input: string) => PurchaseSuggestion[];
    onReturn: (itemId: number) => Promise<PurchaseReturn>;
    // 戻せなかった理由は showInRow に渡す。追加欄が出せなければ false を返すので、呼び出し側で出す
    onUndo: (itemId: number, showInRow: (message: string) => boolean) => void;
  };
};

// D-277：候補から戻した結果（「リストに戻しました。」と「元に戻す」）を出しておく時間。画面下の通知と同じ（共通4）
const RETURNED_NOTICE_MS = 5000;
// D-277：候補の枠と、上の見出しの行・画面の端との間に空ける幅
const SUGGESTIONS_MARGIN_PX = 8;
// D-277：候補の枠を縮めるときの下限（1行は見せる）
const SUGGESTIONS_MIN_HEIGHT_PX = 56;

// D-277：候補を出せる範囲（getBoundingClientRect と同じ基準）。上は、見えている範囲の上端、スクロールする入れ物
// （まとめ表示の分割表示、D-125）の上端、上に残る行（「←」の行・まとめ表示のリストの見出し）の下端のうち、いちばん下。
// 下は、見えている範囲の下端（キーボードが出ていればその上端）と入れ物の下端のうち、上の方。
// 見えている範囲の位置は端末で基準が違うので、screenKeyboard の決まりに合わせる（画面の作り 9）
function suggestionsRoom(anchor: HTMLElement): {
  above: number;
  below: number;
} {
  const anchorRect = anchor.getBoundingClientRect();
  const viewport = window.visualViewport;
  let top =
    viewport && !rectsFollowVisibleAreaHere(viewport) ? viewport.offsetTop : 0;
  let bottom = top + (viewport?.height ?? window.innerHeight);
  for (
    let node = anchor.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (getComputedStyle(node).overflowY === "visible") continue;
    const rect = node.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
    break;
  }
  for (const row of document.querySelectorAll<HTMLElement>(
    "[data-top-row], [data-split-head]",
  )) {
    const rowBottom = row.getBoundingClientRect().bottom;
    if (rowBottom <= anchorRect.top + 1) top = Math.max(top, rowBottom);
  }
  return {
    above: anchorRect.top - top - SUGGESTIONS_MARGIN_PX,
    below: bottom - anchorRect.bottom - SUGGESTIONS_MARGIN_PX,
  };
}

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
  return menuOrSwipeIsOpen();
}

function menuOrSwipeIsOpen(): boolean {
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
// D-149：確定したら保存を待たずに行を出し（UnsavedItemRow）、保存は確定した順に裏で送る（unsavedItems）。保存できたら onAdded で一覧へ移す。
export function AddItemRow({
  ref,
  listId,
  pendingRows = [],
  inline,
  pinned,
  trailing,
  trailingInSplit = false,
  onPasteLines,
  purchases,
}: Props) {
  // D-124：まとめ表示（SC-20）では同じ画面に追加欄が複数並ぶので、ラベル・説明のIDを部品ごとに分ける
  const nameId = useId();
  const hintId = useId();
  const errorId = useId();
  const memoId = useId();
  const [open, setOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const memoRef = useRef<HTMLTextAreaElement | null>(null);
  const memoDraftRef = useRef("");
  const zoneRef = useRef<HTMLButtonElement>(null);
  const openAtPointerDown = useRef(false);
  const menuOpenAtPointerDown = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const draftRef = useRef("");
  const composing = useRef(false);
  const blurredWhileComposing = useRef(false);
  const failedDraft = useRef<string | null>(null);
  const [name, setName] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  // D-142：見える持ち物がない間は、開いていなくても出す。確定して保存を待っている行（D-149）も見える項目なので、
  // その行があるときは出したままにしない（空のリストで入力して欄外へ移ると、保存が終わるまで行の下に空の追加欄が残っていた）
  const keepShown = pinned && pendingRows.length === 0;
  const shown = inline !== undefined || open || keepShown;
  // 入力エラーを出す欄。通信の失敗・件数の上限など欄に関係しないエラーは、確定した行の下に出す（D-149、UnsavedItemRow）
  const [errorField, setErrorField] = useState<"name" | "memo">("name");
  // SC-07-13：入力している間だけ、名前を直すときと同じ入力欄の見た目にする
  const [focused, setFocused] = useState(false);
  const [memoFocused, setMemoFocused] = useState(false);
  // D-161：「まとめて追加」のダイアログを開いている間。ダイアログへカーソルが移っても、欄外へ移ったとして登録・閉じない
  const pasting = useRef(false);
  // D-277：追加欄（名前・メモ・候補）の中にカーソルがあるか。候補は、名前の欄かその候補にカーソルがある間だけ出す
  const [within, setWithin] = useState(false);
  // D-277：候補から戻した結果。5秒出す（「元に戻す」を押す・次の候補を戻すと消える）
  const [returned, setReturned] = useState<PurchaseReturn | null>(null);
  const nameRowRef = useRef<HTMLDivElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  // D-277：日本語の変換中に候補を押したとき。変換中の文字は捨てるので、後から届く変換の確定で欄に戻さない
  const discardComposition = useRef(false);
  const suggestions =
    purchases && within && !memoFocused ? purchases.suggest(name) : [];
  const suggestionsShown =
    purchases !== undefined &&
    within &&
    (suggestions.length > 0 || returned !== null);
  // 候補の行・結果の表示が変わったら、置き場所を測り直す（名前の長さで行の高さが変わる）
  const suggestionsLayoutKey = suggestionsShown
    ? `${suggestions.map((suggestion) => suggestion.id).join(",")}:${returned === null ? "" : "r"}`
    : null;

  // D-277：候補は入力欄の上に重ねて出す（行を増やして入力欄を下へ押さない）。上に入りきらないとき
  // （リストの最初の方で、すぐ上が見出しの行のとき）は、広い方（上か、入力欄の下）に出し、それでも入りきらなければ
  // 枠の中を動かせるようにする（キーボードの下・見出しの行の下に隠さない）。表示する前に測って data-below を付ける
  useLayoutEffect(() => {
    const box = suggestionsRef.current;
    const anchor = nameRowRef.current;
    if (suggestionsLayoutKey === null || !box || !anchor) return;
    box.style.maxHeight = "";
    const room = suggestionsRoom(anchor);
    const below = box.offsetHeight > room.above && room.below > room.above;
    box.toggleAttribute("data-below", below);
    box.style.maxHeight = `${Math.max(below ? room.below : room.above, SUGGESTIONS_MIN_HEIGHT_PX)}px`;
  }, [suggestionsLayoutKey]);

  useEffect(() => {
    if (returned === null) return;
    const timer = window.setTimeout(
      () => setReturned(null),
      RETURNED_NOTICE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [returned]);

  // D-277：候補を押した。打っていた文字は新しい項目にせずに捨て、押した項目を今日のリストへ戻す。
  // 続けて次を打てるよう、欄は開いたままカーソルを名前の欄に置く（キーボードを下げない）。
  // 変換中の文字も捨てる。Enter・欄外の確定と重ならないよう、入力は送る前に空にする
  async function returnPurchase(itemId: number) {
    if (!purchases) return;
    if (composing.current) discardComposition.current = true;
    composing.current = false;
    blurredWhileComposing.current = false;
    draftRef.current = "";
    memoDraftRef.current = "";
    failedDraft.current = null;
    setName("");
    setMemo("");
    setError(null);
    setReturned(null);
    if (document.activeElement !== inputRef.current) {
      focusWithoutReveal(inputRef.current);
    }
    const result = await purchases.onReturn(itemId);
    // ほかの人が先に戻していたとき（戻した項目も失敗もない）は、何も出さない（候補が「追加済み」に変わる）
    setReturned(result.returned || result.error ? result : null);
    // 戻した項目が追加欄より上に出ると、欄が1行分下がる。Enter で続けて足したときと同じく、見える所へ出す
    requestAnimationFrame(() => {
      if (document.activeElement !== inputRef.current) return;
      if (!keepAboveKeyboard(groupRef.current, true)) revealOnDesktop();
    });
  }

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
      menuOpenAtPointerDown.current = menuOrSwipeIsOpen();
    }
    window.addEventListener("pointerdown", remember, true);
    return () => window.removeEventListener("pointerdown", remember, true);
  }, []);

  // D-134：空きを押したら、すぐ入力できるようにする。スマホでキーボードを出すには、押した操作の中で
  // フォーカスを移す必要があるので、入力欄を描いてから（flushSync）同じ処理の中でフォーカスする。
  // 指の端末では Safari に画面を動かさせず、位置は keepAboveKeyboard が決める（onFocus）
  function openEditor() {
    flushSync(() => setOpen(true));
    focusEditor();
  }

  function focusEditor() {
    focusWithoutReveal(inputRef.current);
    // パソコンでは、開いた欄を下の帯と右下の「＋」に隠れない所まで出す（D-154）
    if (!window.matchMedia("(pointer: coarse)").matches) revealOnDesktop();
  }

  // D-134：指・マウスで押したときは、ほかに開いていたものがあれば閉じるだけにする。
  // キーボード（Enter・スペース）で押したとき（detail が0）は、いつも開く
  function openFromTap(event: MouseEvent<HTMLElement>) {
    if (event.detail !== 0 && openAtPointerDown.current) return;
    openEditor();
  }

  // D-154：「＋」は追加するためのボタンなので、入力中の欄があっても開く（その欄は欄外を押したときと同じく、
  // 離したときに確定して閉じる）。メニュー・スワイプで開いた行があるときは、空きと同じく閉じるだけにする
  function openFromButton(event: MouseEvent<HTMLElement>) {
    if (event.detail !== 0 && menuOpenAtPointerDown.current) return;
    openEditor();
  }

  // D-161：ダイアログを閉じた後。「分けずに1件として貼る」は、今までどおり書いている名前の後ろに貼る（改行は空白、V-08）。
  // 押した操作の続きなので、欄を出してカーソルを置く（スマホでキーボードを出すため、描いてから同じ処理でフォーカスする）。
  // それ以外（追加した・キャンセル）は、何も書いていなければ欄外を押したときと同じく閉じる
  function finishPaste(insert?: string) {
    pasting.current = false;
    if (insert !== undefined) {
      const next = Array.from(`${draftRef.current}${insert}`)
        .slice(0, ITEM_NAME_MAX_LENGTH)
        .join("");
      draftRef.current = next;
      flushSync(() => {
        setOpen(true);
        setName(next);
      });
      const field = inputRef.current;
      focusWithoutReveal(field);
      field?.setSelectionRange(field.value.length, field.value.length);
      return;
    }
    if (
      trimLikeLaravel(draftRef.current) === "" &&
      trimLikeLaravel(memoDraftRef.current) === ""
    ) {
      closeEditor(false);
      return;
    }
    // 貼る前に書いていた名前は残す。続きを書く・Enter・欄外で確定できるよう、欄にカーソルを戻す
    focusWithoutReveal(inputRef.current);
  }

  useImperativeHandle(ref, () => ({
    openFromTap,
    openFromButton,
    focusEditor,
    finishPaste,
  }));

  // パソコンで、追加欄（名前とメモ）を、下の帯と SC-07 の右下の「＋」に隠れない所まで出す（下を176px空ける、
  // まとまりの scroll-mb-44。D-154）。足りないときだけ、まとまりの下端を空けた分の上にそろえる。
  // - 空ける幅は入力欄（textarea）ではなくまとまり（div）に付ける。Chrome は textarea に付けた scroll-margin を
  //   scrollIntoView で使わず、欄を画面の下端ぴったりに置く。
  // - block: "nearest" は使わない。Chrome は欄がもう全部見えていると、空ける幅が足りなくても動かさない。
  //   この2つで、Enter で続けて足すと欄が下の帯の下へ沈んでいた
  function revealOnDesktop() {
    const group = groupRef.current;
    if (!group) return;
    const margin = parseFloat(getComputedStyle(group).scrollMarginBottom) || 0;
    if (group.getBoundingClientRect().bottom + margin > window.innerHeight) {
      group.scrollIntoView({ block: "end" });
    }
  }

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
    if (inline) {
      inline.onClose(
        focusZone && !window.matchMedia("(pointer: coarse)").matches,
      );
      return;
    }
    // D-142：見える持ち物がない間は閉じずに出したままにする（入力を捨てるだけ）。キーボード（Enter・Esc）で
    // 閉じようとしたときは、指で操作する端末ではカーソルを外してキーボードを下げる。パソコンではカーソルを残す
    if (keepShown) {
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

  function save(reason: "enter" | "blur") {
    if (composing.current) {
      if (reason === "blur") blurredWhileComposing.current = true;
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
    // 入力エラーを出したままの同じ入力は、欄外へ移っただけで確かめ直さない（C-04）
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

    // D-149（利用者の指示）：iPhone のリマインダーのように、保存を待たずに行を出して欄を空にし、すぐ次を書けるようにする。
    // 入力は先に空にするので、Enter と blur が続いても同じ入力を二重に送らない
    draftRef.current = "";
    memoDraftRef.current = "";
    failedDraft.current = null;
    setName("");
    setMemo("");
    setError(null);
    const next = addUnsavedItem(listId, submitted, submittedMemo, inline);
    if (inline && next !== undefined) inline.onAdvance(next);

    if (reason === "blur") {
      // D-134：入力して欄外を押したときは、行を出して閉じる（保存は裏で続ける）
      closeEditor(false);
      return;
    }
    // 同じ入力欄を残すのでキーボードを閉じず、増えた行の下でも入力位置が見えるようにする。
    // 指で操作する端末では、追加欄（名前とメモ）をキーボードのすぐ上に置く（keepAboveKeyboard）。
    // パソコンは欄が見える所までスクロールする（2つを続けて動かすと、2段階に動いて見えるため分ける）
    requestAnimationFrame(() => {
      if (document.activeElement !== inputRef.current) return;
      if (!keepAboveKeyboard(groupRef.current, true)) revealOnDesktop();
    });
  }

  // Enter（スマホの「改行」）で確定する。keydown で受け取れなかった改行（ItemNameField が止める）も同じ
  function handleEnter() {
    if (composing.current) return;
    // D-134：空のままのEnterは、送らずに閉じる（V-08 の必須エラーは出さない）。保存中の行があっても閉じる（D-149）。
    // D-141：メモを書いているときの空のEnterは閉じずに、名前の必須エラーを出す（save で確かめる）
    if (
      trimLikeLaravel(draftRef.current) === "" &&
      trimLikeLaravel(memoDraftRef.current) === ""
    ) {
      closeEditor(true);
      return;
    }
    save("enter");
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
    // D-134：Escは送らずに閉じる（入力中の文字を捨てる）。確定した分は保存中でも裏で送り続ける（D-149）
    if (event.key === "Escape") {
      closeEditor(true);
      return;
    }
    handleEnter();
  }

  // D-141：メモの欄の Enter は改行（登録しない）。Esc は名前の欄と同じく、送らずに閉じる（変換を取り消す Esc は除く）
  function handleMemoKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Escape") return;
    if (composing.current || event.nativeEvent.isComposing) return;
    event.preventDefault();
    closeEditor(true);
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
    discardComposition.current = false;
    if (blurredWhileComposing.current) {
      blurredWhileComposing.current = false;
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!(active instanceof Node && groupRef.current?.contains(active)))
          save("blur");
      });
    }
  }

  // D-134：まとめ表示（SC-20）だけ、「よく使う項目から追加」を一覧のいちばん下の右端に置く。
  // 追加欄を開いても閉じても同じ場所に残す。ボタン（32px）の押せる範囲は上下に6pxずつ広がるので、
  // 上を6pxあけて、空き（押すと追加）と重ねない。
  // D-233（利用者の指示）：分割表示では出さない（上のリストでは画面の中ほどに来るため）。画面の下の帯に1つだけ置く（CombinedViewDetail）
  // D-252：「非表示」があるときは、分割表示でも行を残す。「非表示」の一覧はこの行を基準に開く（relative）
  const bottomRow = trailing && (
    <div
      className={`relative flex justify-end pt-1.5 pb-1 ${trailingInSplit ? "" : "split:hidden"}`}
    >
      {trailing}
    </div>
  );

  // D-149：確定して保存を待っている行・失敗した行。保存できた持ち物（全体の末尾＝未分類の最後に入る）のすぐ下、追加欄の上に出す。
  // 保存できるまでは一覧（items）に入れないので、件数・ドラッグ・選ぶ表示・共同編集の読み直しの対象にならない
  // 未分類の入れ物（GroupSection の UngroupedSection）は一覧と追加欄の間を gap-1（4px）空けるので、上を詰めて下を空け、
  // 保存できて一覧へ移ったときと、行も追加欄も同じ位置にする
  const unsavedRows = pendingRows.length > 0 && (
    <ul className="-mt-1 mb-1 flex flex-col">
      {pendingRows.map((row) => (
        <UnsavedItemRow
          key={row.key}
          item={row}
          onRetry={() => retryUnsavedItem(listId, row.key)}
          onDiscard={() => discardUnsavedItem(listId, row.key)}
        />
      ))}
    </ul>
  );

  if (!shown) {
    return (
      <div className="flex flex-col">
        {unsavedRows}
        {/* D-134（利用者の指示）：最後の持ち物の下に、何も描かない1行分の空きを必ず残し、押すと追加欄を開く。
            キーボード・読み上げでは「項目を追加」のボタンとして使え、カーソルが来たときだけ枠を出す */}
        <button
          ref={zoneRef}
          type="button"
          onClick={openFromTap}
          aria-label="項目を追加"
          className="block min-h-12 w-full cursor-text rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand large:min-h-14 xlarge:min-h-16"
        />
        {bottomRow}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {unsavedRows}
      <div
        ref={groupRef}
        // パソコンで下の帯と右下の「＋」に隠れないよう、出すときは下を空ける（revealOnDesktop）。指で操作する端末は
        // 入力中に帯と「＋」を隠し、位置は keepAboveKeyboard が決める
        className="flex scroll-mb-44 flex-col gap-1 border-b border-line-soft pointer-coarse:scroll-mb-2"
        role="group"
        aria-label="項目の追加"
        onFocus={() => setWithin(true)}
        onBlur={(event) => {
          if (movedWithinEditor(event)) return;
          setWithin(false);
          // キーボードで候補のボタンから欄の外へ移ったときも、名前・メモの欄から移ったときと同じ欄外の操作にする
          if (suggestionsRef.current?.contains(event.target)) save("blur");
        }}
      >
        <label htmlFor={nameId} className="sr-only">
          項目名
        </label>
        <p id={hintId} className="sr-only">
          Enter、または入力欄の外を押すと保存します。空のままEnterかEscで閉じます。メモは任意で、名前と一緒に保存します。
        </p>
        {/* SC-07-13（利用者の指示）：入力前も、ほかの持ち物の行と同じ高さ（「…」ボタンと同じ高さ）にする */}
        {/* D-135・D-153：文字の大きさに合わせ、持ち物の行と同じ高さ・文字にする（小は48px・16px、中は56px・18px、
          大は64px・20px。行は「…」の高さに上下2pxずつ足す、D-219） */}
        {/* D-142：名前の欄は長い名前も折り返して縦に伸びるので、チェック欄は名前の1行目の高さにそろえる */}
        <div
          ref={nameRowRef}
          className="relative flex items-start gap-2 pt-0.5"
        >
          {suggestionsShown && (
            <PurchaseSuggestionList
              ref={suggestionsRef}
              suggestions={suggestions}
              returned={returned}
              onReturn={(itemId) => void returnPurchase(itemId)}
              onUndo={(itemId) => {
                // キーボードで押したときは、押したボタンが消えるので名前の欄へ戻す
                if (document.activeElement !== inputRef.current) {
                  focusWithoutReveal(inputRef.current);
                }
                setReturned(null);
                purchases.onUndo(itemId, (message) => {
                  // 入力中は画面下の知らせがキーボードに隠れるので、押した所に出す
                  if (!groupRef.current?.contains(document.activeElement)) {
                    return false;
                  }
                  setReturned({ returned: null, error: message });
                  return true;
                });
              }}
            />
          )}
          <span className={FIRST_LINE}>
            <input
              type="checkbox"
              disabled
              checked={false}
              aria-label="新しい項目（保存前）"
              className="size-5 shrink-0 large:size-6 xlarge:size-7"
            />
          </span>
          {/* 項目名とメモは手入力する欄なので、ブラウザに自動入力が不要なことを伝える。 */}
          <ItemNameField
            {...focusOnTapProps}
            ref={inputRef}
            id={nameId}
            value={name}
            placeholder="項目を追加…"
            autoComplete="off"
            enterKeyHint="enter"
            aria-invalid={Boolean(error) && errorField === "name"}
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
            // D-161（利用者の指示）：2行以上を貼り付けたら、貼らずに「まとめて追加」のダイアログを開く。
            // 読み取れる行が1つだけなら、今までどおり貼る（改行・タブは空白になる、V-08）
            onPaste={(event) => {
              const text = event.clipboardData.getData("text/plain");
              if (!onPasteLines || !hasSeveralRows(text)) return;
              event.preventDefault();
              pasting.current = true;
              onPasteLines(text);
            }}
            onFocus={() => {
              setFocused(true);
              // iPhone で上がりすぎないよう、追加欄をキーボードのすぐ上に置く
              keepAboveKeyboard(groupRef.current);
              // D-142：出したままの追加欄でも、入力を始めたら開いた扱いにする（最初の1件を足して見える持ち物が
              // できても、続けて入力できるように）
              setOpen(true);
            }}
            onBlur={(event) => {
              setFocused(false);
              if (pasting.current) return;
              if (!movedWithinEditor(event)) save("blur");
            }}
            onCompositionStart={() => {
              composing.current = true;
              discardComposition.current = false;
            }}
            onCompositionEnd={(event) => {
              // D-277：変換中に候補を押したときは、確定した文字を欄に戻さない（捨てた入力が新しい項目にならないように）
              const value = discardComposition.current
                ? ""
                : event.currentTarget.value;
              draftRef.current = value;
              setName(value);
              handleCompositionEnd();
            }}
            // SC-07-13（利用者の指示）：入力している間だけ、名前を直すときと同じ入力欄（白地と枠）にする。
            // ふだんは下線だけで、ほかの行と列をそろえる。エラーのときは赤い枠（aria-invalid）。
            // 入力前は行の高さいっぱい（小は44px、中は52px、大は60px）を押せるようにし、文字は上下の中央に置く。
            // 枠（小は36px、中・大は40px）は上下の余白を足して同じ高さにするので、押しても行の高さは変わらない。
            // D-142：長い名前は折り返して、書いた分だけ縦に伸びる。
            // パソコンで下を空ける幅は、名前とメモのまとまりに付ける（revealOnDesktop）。指で操作する端末は入力中に帯を隠すので、
            // ほとんど空けない（空けるとキーボードの上に隙間ができて上がりすぎる。位置は keepAboveKeyboard が直す）
            className={`pointer-coarse:scroll-mb-2 ${focused ? `${ITEM_NAME_FIELD} my-1 large:my-1.5 xlarge:my-2.5` : "min-w-0 flex-1 bg-transparent py-2.5 pr-2 outline-none placeholder:text-faint large:py-3 xlarge:py-4"}`}
          />
        </div>
        {/* D-145：文字数は欄の中の右端に出すので、欄の下には行を使わない（ItemNameField・MemoField）。
            名前の入力エラー（メモだけを書いたときの必須など）は、名前の欄のすぐ下に出す（利用者の指示） */}
        {error && errorField === "name" && (
          <p
            id={errorId}
            role="alert"
            className="pl-7 text-sm text-danger large:pl-8 xlarge:pl-9"
          >
            {error}
          </p>
        )}
        {/* D-141：名前の下に「メモを追加」。名前と左端をそろえ、入力している間だけ枠を出す（名前の欄と同じ）。
            Enter は改行で、登録は名前の欄の Enter か、2つの欄の外を押したとき */}
        <div className="pb-2 pl-7 large:pl-8 xlarge:pl-9">
          <label htmlFor={memoId} className="sr-only">
            メモ
          </label>
          <MemoField
            {...focusOnTapProps}
            ref={memoRef}
            id={memoId}
            value={memo}
            placeholder="メモを追加"
            autoComplete="off"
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
              keepAboveKeyboard(groupRef.current);
              setOpen(true);
            }}
            onBlur={(event) => {
              setMemoFocused(false);
              if (pasting.current) return;
              if (!movedWithinEditor(event)) save("blur");
            }}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => {
              memoDraftRef.current = event.currentTarget.value;
              setMemo(event.currentTarget.value);
              handleCompositionEnd();
            }}
            className={`pointer-coarse:scroll-mb-2 ${memoFocused ? "field min-h-9 px-2 py-1 large:min-h-10" : "min-h-8 bg-transparent py-1 pr-2 outline-none placeholder:text-sm placeholder:text-faint"}`}
          />
          {error && errorField === "memo" && (
            <p id={errorId} role="alert" className="mt-1 text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
      {bottomRow}
    </div>
  );
}
