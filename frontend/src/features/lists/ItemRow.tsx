"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useCallback,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  focusOnTapProps,
  focusWithoutReveal,
  keepAboveKeyboard,
} from "@/lib/keepAboveKeyboard";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import { trimLikeLaravel } from "@/features/auth/validation";
import { RESERVED_GROUP_NAME } from "@/features/grouping/validation";
import type { PackingListItem } from "@/types/api";
import type { LastChecked } from "./lastChecked";
import { ItemNameField } from "./ItemNameField";
import { MemoField } from "./MemoField";
import { SaveFailedNotice } from "./SaveFailedNotice";
import { SwipeDeleteLayer } from "./SwipeDeleteLayer";
import {
  withUnsavedEdit,
  type ItemEditBody,
  type UnsavedEdit,
} from "./unsavedEdits";
import { useSwipeToDelete } from "./useSwipeToDelete";
import {
  ITEM_NAME_MAX_LENGTH,
  normalizeMemo,
  validateItemName,
  validateMemo,
} from "./validation";

// 持ち物の名前の入力欄。名前を直すときと、末尾の追加欄で入力しているときに同じ見た目にする（利用者の指示）
// D-135・D-153：名前を直す欄の文字も、文字の大きさに合わせる（小16px・中18px・大20px。中・大は枠40px）。
// D-142：名前の欄は折り返す欄（textarea）で文字が上に寄るので、上下の余白を4.5pxにして1行目を枠の上下の中央に置く
export const ITEM_NAME_FIELD =
  "field min-h-9 min-w-0 flex-1 px-2 py-[4.5px] large:min-h-10 large:text-lg xlarge:text-xl";

// D-141：メモがある行・編集中の行は、チェック欄・前回の日付・チェックした人を、名前の1行目の高さ（「…」と同じ
// 高さ。文字の大きさが小は44px、中は52px、大は60px）の中で上下の中央に置き、名前の1行目にそろえる
export const FIRST_LINE =
  "flex shrink-0 items-center h-11 large:h-13 xlarge:h-15";

type Props = {
  item: PackingListItem;
  // D-122：繰り返し利用のグループの持ち物に出す「前回 11/23・2日前」。出さないときは null
  lastChecked?: LastChecked | null;
  // D-150：まだ保存できていない名前・メモの編集（保存中・失敗した）。行には書いた内容を出す
  unsavedEdit?: UnsavedEdit;
  // D-150：削除に失敗した理由。行は元の位置に戻っていて、その行の下に出す
  deleteError?: string | null;
  // D-146：チェックを押したとき。表示を変えて保存するのはリストの側（行が隠れても保存と失敗の扱いを続けるため）
  onToggleCheck: (item: PackingListItem) => void;
  // D-150：名前・メモを確定した・削除したとき。保存を待たずに画面を変え、保存と失敗の扱いはリストの側
  // （削除した行は消え、保存中に画面を離れることもあるため）
  onEdit: (item: PackingListItem, body: ItemEditBody) => void;
  onDelete: (item: PackingListItem) => void;
  // D-150：失敗した編集の「もう一度保存」「取り消す」
  onRetryEdit: (item: PackingListItem) => void;
  onDiscardEdit: (item: PackingListItem) => void;
  // SC-07-10・17：「よく使う項目に保存」を選んだとき
  onSaveAsFavorite: (item: PackingListItem) => void;
  // D-166：「グループにする」を選んだとき。項目の名前で空のグループを作り、この項目は見出しに変わる
  onConvertToGroup: (item: PackingListItem) => void;
  // 並べ替えの保存中は、続けて動かせないようにする
  sortDisabled: boolean;
  // ドラッグ中のすき間は、実際に置けるときだけ示す。
  dropAllowed?: boolean;
  // D-111：ほかの持ち物が重ねられていて、離すとこの持ち物がグループになるか
  combineTarget?: boolean;
  // D-105：左スワイプで「削除」を出している行か。開けるのは1行だけなので、親が持つ
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
};

// 行が隠れたときに、次の行のチェック欄へカーソルを移すためのID（SC-07-7）
export function itemCheckboxId(itemId: number): string {
  return `item-checkbox-${itemId}`;
}

// SC-07-7〜10 持ち物の行。左からチェック、名前、「…」。行のどこをつかんでも並べ替えられる（SC-07-9）
export function ItemRow({
  item,
  lastChecked = null,
  unsavedEdit,
  deleteError = null,
  onToggleCheck,
  onEdit,
  onDelete,
  onRetryEdit,
  onDiscardEdit,
  onSaveAsFavorite,
  onConvertToGroup,
  sortDisabled,
  dropAllowed = false,
  combineTarget = false,
  swipeOpen,
  onSwipeOpenChange,
}: Props) {
  // D-150：行に出す名前・メモ。保存中・失敗した編集があれば、書いた内容を出す
  const shown = withUnsavedEdit(item, unsavedEdit);
  const editError = unsavedEdit?.error ?? null;
  const [editing, setEditing] = useState(false);
  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    // 名前を入力している間は並べ替えない
    disabled: sortDisabled || editing,
    // D-98：別のグループへ動かせるので、どのグループの持ち物かを相手に伝える
    data: { groupId: item.group_id },
    attributes: { role: "listitem", roleDescription: "並べ替えできる項目" },
  });
  // 行そのものを持ち手にする。キーボードは行にカーソルがあるときだけ持ち上げ、
  // 中のボタン・入力欄でのスペースキーは、それぞれの操作に使う
  const setRowRef = useCallback(
    (node: HTMLLIElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  const menuId = useId();
  const errorId = useId();
  const lastCheckedId = useId();
  const checkerId = useId();
  // D-130：共同編集のリストで、チェックした人の表示名を出す（自分の分も出す）。
  // 外した持ち物には出さないが、繰り返し利用のグループでは「前回」の日付と一緒に、前回チェックした人を残す
  const checker =
    item.checked_by && (item.is_checked || lastChecked)
      ? item.checked_by.display_name
      : null;
  const [draft, setDraft] = useState(shown.name);
  // D-141：名前を押したときも、メモを押したときも、名前とメモの2つの欄を出してまとめて保存する
  const [memoDraft, setMemoDraft] = useState(shown.memo ?? "");
  const [memoFocused, setMemoFocused] = useState(false);
  // 入力エラーを出す欄（D-145）。通信の失敗などは保存を待たないので、行の下に出す（unsavedEdit・deleteError）
  const [errorField, setErrorField] = useState<"name" | "memo">("name");
  const editRef = useRef<HTMLDivElement>(null);
  const nameFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const memoFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const memoId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainer = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuContainer, menuOpen, closeMenu);
  // D-125：画面（分割表示では上下のリスト）の下に入りきらないときは、上に開く
  const menu = useRef<HTMLUListElement>(null);
  useMenuPlacement(menuOpen, menu, menuContainer);
  const [error, setError] = useState<string | null>(null);
  // D-105：「…」の「削除」と同じく、確認なしで削除する（押した時点で確定し、戻す操作はない、D-140）。
  // 名前の入力中・メニューを開いている間・並べ替えの保存中・ドラッグ中は横に引かない
  const swipeContainer = useRef<HTMLDivElement>(null);
  const swipe = useSwipeToDelete({
    container: swipeContainer,
    disabled: sortDisabled || editing || menuOpen || active !== null,
    open: swipeOpen,
    onOpenChange: onSwipeOpenChange,
    onDelete: () => deleteItem(),
  });

  // D-141：メモがある行と編集中の行は、チェック欄などを名前の1行目にそろえる。メモがない行は今までどおり
  // 行の上下の中央にそろえ、包む要素も display: contents にして形を変えない
  const hasMemo = shown.memo !== null && !editing;
  const topAligned = editing || hasMemo;
  const firstLine = topAligned ? FIRST_LINE : "contents";

  // SC-07-8・D-141：名前かメモを押したら、2つの欄を出して押した方へカーソルを入れる。
  // スマホでキーボードを出すため、欄を描いてから（flushSync）押した操作の中でフォーカスする
  function startEditing(target: "name" | "memo") {
    flushSync(() => {
      // D-150：保存中・失敗した編集があれば、書いた内容の続きから直す
      setDraft(shown.name);
      setMemoDraft(shown.memo ?? "");
      // 欄を閉じたときは blur が届かないことがあるので、開くたびに入力中の印を戻す（メモへ入れば onFocus で付く）
      setMemoFocused(false);
      setError(null);
      setEditing(true);
    });
    const field =
      target === "memo" ? memoFieldRef.current : nameFieldRef.current;
    if (!field) return;
    // 指の端末では Safari に画面を動かさせず、位置は keepAboveKeyboard が1回で決める
    focusWithoutReveal(field);
    // 続きを書けるよう、カーソルは文の最後に置く
    field.setSelectionRange(field.value.length, field.value.length);
    // iPhone で上がりすぎないよう、名前とメモの欄をキーボードのすぐ上に置く
    keepAboveKeyboard(editRef.current);
  }

  function cancelEditing() {
    setDraft(shown.name);
    setMemoDraft(shown.memo ?? "");
    setError(null);
    setEditing(false);
  }

  // SC-07-8：入力を確定したら保存する（API-11）。D-141：変わった項目だけを送り、メモの空欄はメモを消す。
  // D-150（利用者が案から選んだ）：保存を待たずに欄を閉じて書いた内容を出し、保存は裏で送る（ListDetail・unsavedEdits）。
  // 保存中も行はそのまま使え、失敗したら書いた内容のまま行の下に理由と「もう一度保存」「取り消す」を出す
  function saveEdit() {
    // D-144：名前もメモも空にして確定したら、名前を保存せずにこの持ち物を削除する（確認なし、D-140）。
    // メモが残っているときは、書いたメモを消さないよう今までどおり名前の必須エラーにする（D-141）
    if (trimLikeLaravel(draft) === "" && normalizeMemo(memoDraft) === null) {
      setEditing(false);
      deleteItem();
      return;
    }

    // 行に出している内容（保存中・失敗した編集を含む）と比べる
    const renamed = trimLikeLaravel(draft) !== shown.name;
    const memoChanged = normalizeMemo(memoDraft) !== shown.memo;
    // 変わっていなければ送らずに戻す
    if (!renamed && !memoChanged) {
      setEditing(false);
      setError(null);
      return;
    }

    const invalidName = renamed ? validateItemName(draft) : undefined;
    const invalidMemo = validateMemo(memoDraft);
    if (invalidName || invalidMemo) {
      setErrorField(invalidName ? "name" : "memo");
      setError(invalidName ?? invalidMemo ?? null);
      return;
    }

    setError(null);
    setEditing(false);
    onEdit(item, {
      ...(renamed && { name: draft }),
      ...(memoChanged && { memo: memoDraft }),
    });
  }

  // D-141：名前の欄とメモの欄の間を移っただけでは保存しない。2つの欄の外へ移ったら保存する。
  // エラーを出している間は、ほかを押しただけでは送り直さない
  function handleEditBlur(event: FocusEvent<HTMLElement>) {
    if (
      event.relatedTarget instanceof Node &&
      editRef.current?.contains(event.relatedTarget)
    ) {
      return;
    }
    if (!error) saveEdit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // 日本語の変換を確定する Enter では保存しない
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      saveEdit();
    }
    if (event.key === "Escape") cancelEditing();
  }

  // D-141：メモの欄の Enter は改行。Esc は名前の欄と同じく取りやめる（変換を取り消す Esc は除く）
  function handleMemoKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      cancelEditing();
    }
  }

  // SC-07-10：確認なしで削除する（API-12、D-27）。D-150：押した瞬間に行を消し、削除はリストの側が裏で送る
  function deleteItem() {
    setMenuOpen(false);
    onDelete(item);
  }

  return (
    // SC-07-9・D-03（利用者の指示で変更）：行のどこをつかんでも上下に動かせる。
    // チェック・名前の入力欄・「…」から始めた操作は、並べ替えにしない（components/dragSensors）
    <li
      ref={setRowRef}
      {...attributes}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる
      className={`flex cursor-grab touch-pan-y touch-pinch-zoom flex-col border-b border-line-soft bg-background select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isDragging ? (dropAllowed ? "relative" : "opacity-0") : ""} ${combineTarget ? "relative z-10" : ""}`}
    >
      {combineTarget && (
        // D-111：すき間の点線と見分けられるよう、重ねられた行は実線の緑の枠で囲む。
        // 真上に浮かせた行が重なっても枠が見えるよう、行より少し外へ広げる
        <div
          aria-hidden="true"
          data-combine-target
          className="pointer-events-none absolute -inset-x-1.5 -inset-y-1 z-10 rounded-xl border-2 border-brand bg-brand-soft/40"
        />
      )}
      {isDragging && dropAllowed && (
        // D-98：すき間の寸法と移動先の判定を変えず、収まる場所を枠の形でも示す。
        // 色は画面の地に合わせた緑の点線と薄い緑（利用者の指示）
        <div
          aria-hidden="true"
          data-drag-insertion
          className="pointer-events-none absolute inset-x-0 inset-y-1 z-10 rounded-lg border-2 border-dashed border-brand/60 bg-brand-soft/70"
        />
      )}
      <div
        ref={swipeContainer}
        className={`relative ${swipe.offset < 0 ? "overflow-hidden" : ""}`}
      >
        <SwipeDeleteLayer
          visible={swipe.offset < 0}
          open={swipe.isOpen}
          label={`${shown.name}を削除`}
          // 消す前に閉じる（削除に失敗して行が残ったときに、開いたままにしない）
          onDelete={() => {
            onSwipeOpenChange(false);
            deleteItem();
          }}
        />
        {/* 行の中身だけを横にずらし、下の赤い「削除」を見せる。並べ替えの位置（li の transform）とは分ける */}
        <div
          {...swipe.handlers}
          style={
            swipe.offset < 0
              ? { transform: `translateX(${swipe.offset}px)` }
              : undefined
          }
          className={`relative flex flex-col gap-1 bg-background ${swipe.swiping ? "" : "transition-transform duration-200"}`}
        >
          <div
            className={`flex gap-2 ${topAligned ? "items-start" : "items-center"} ${isDragging ? "opacity-0" : ""}`}
          >
            <span className={firstLine}>
              <input
                type="checkbox"
                id={itemCheckboxId(item.id)}
                checked={item.is_checked}
                aria-label={shown.name}
                // 前回チェックした日も、チェック欄の説明として読み上げる（D-122）
                aria-describedby={[
                  hasMemo && memoId,
                  lastChecked && lastCheckedId,
                  checker && checkerId,
                  errorId,
                ]
                  .filter(Boolean)
                  .join(" ")}
                // D-146：押した瞬間に表示を変え、保存は裏で送る（ListDetail）
                onChange={() => onToggleCheck(item)}
                // D-135・D-153：文字の大きさが「中」「大」のときは、チェック欄も大きくする（20・24・28px）
                className="size-5 shrink-0 large:size-6 xlarge:size-7"
              />
            </span>
            {editing ? (
              // D-141：名前の欄の下にメモの欄。名前の欄は1行目の高さ（44px）の中央に置き、チェック欄・「…」とそろえる
              <div
                ref={editRef}
                className="min-w-0 flex-1 pt-1 pb-2 large:pt-1.5 xlarge:pt-2.5"
              >
                <ItemNameField
                  {...focusOnTapProps}
                  ref={nameFieldRef}
                  value={draft}
                  maxChars={ITEM_NAME_MAX_LENGTH}
                  aria-label="項目名"
                  aria-invalid={Boolean(error) && errorField === "name"}
                  aria-describedby={errorId}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setError(null);
                  }}
                  onKeyDown={handleKeyDown}
                  onEnterKey={() => saveEdit()}
                  onBlur={handleEditBlur}
                  // D-142：長い名前も折り返して全部見えるよう、書いた分だけ縦に伸びる欄にする
                  className={ITEM_NAME_FIELD}
                />
                {/* D-145：文字数は欄の中の右端に出すので、欄の下には行を使わない（ItemNameField）。
                    名前の入力エラーは、その欄のすぐ下に出す（利用者の指示） */}
                {error && errorField === "name" && (
                  <p
                    id={errorId}
                    role="alert"
                    className="mt-1 text-sm text-danger"
                  >
                    {error}
                  </p>
                )}
                <MemoField
                  {...focusOnTapProps}
                  ref={memoFieldRef}
                  value={memoDraft}
                  placeholder="メモを追加"
                  aria-label="メモ"
                  aria-invalid={Boolean(error) && errorField === "memo"}
                  aria-describedby={errorId}
                  onChange={(event) => {
                    setMemoDraft(event.target.value);
                    setError(null);
                  }}
                  onKeyDown={handleMemoKeyDown}
                  onFocus={() => setMemoFocused(true)}
                  onBlur={(event) => {
                    setMemoFocused(false);
                    handleEditBlur(event);
                  }}
                  // D-141（利用者の指示）：メモが空で入力していない間は、追加欄と同じく「メモを追加」を小さく薄い文字で
                  // 出すだけにし、枠を出さない。枠の太さ・余白は同じにして、押して枠が出ても文字の位置と高さを変えない
                  className={`mt-1 min-h-9 px-2 py-1 large:min-h-10 ${memoFocused || memoDraft !== "" || (error && errorField === "memo") ? "field" : "rounded-[0.625rem] border-[1.5px] border-transparent bg-transparent outline-none placeholder:text-sm placeholder:text-faint"}`}
                />
                {error && errorField === "memo" && (
                  <p
                    id={errorId}
                    role="alert"
                    className="mt-1 text-sm text-danger"
                  >
                    {error}
                  </p>
                )}
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => startEditing("name")}
                  // D-135・D-153：文字の大きさ（アカウント設定で選ぶ）。小は16px・行44px、中（初め）は18px・52px、大は20px・60px。
                  // D-141：メモがある行は、名前の1行目を「…」と同じ高さの中央に置く
                  className={`block w-full cursor-grab text-left wrap-break-word large:text-lg xlarge:text-xl ${hasMemo ? "pt-2.5 large:pt-3 xlarge:pt-4" : ""}`}
                >
                  {shown.name}
                </button>
                {hasMemo && (
                  // D-141：名前のすぐ下に、名前と左端をそろえて小さめの薄い文字で出す。改行はそのまま、長くても全文を出す。
                  // 押すとメモの欄にカーソルを入れて編集する
                  <button
                    type="button"
                    id={memoId}
                    onClick={() => startEditing("memo")}
                    className="block w-full cursor-grab pb-2.5 text-left text-sm whitespace-pre-wrap text-muted wrap-break-word large:pb-3 large:text-base xlarge:pb-4 xlarge:text-lg"
                  >
                    <span className="sr-only">メモ：</span>
                    {shown.memo}
                  </button>
                )}
              </div>
            )}
            {/* D-122：繰り返し利用のグループだけ、名前の右に前回チェックした日を小さく出す。
                名前を入力している間は、入力欄を広く使うので出さない。
                サーバーとブラウザで日付の境目がずれても、ブラウザの表示を使う */}
            {lastChecked && !editing && (
              // 幅の狭いスマホでは日付と「n日前」を2行に重ねて名前の幅を残し、640px以上では「・」でつないで1行にする
              <span className={firstLine}>
                <span
                  id={lastCheckedId}
                  suppressHydrationWarning
                  className="flex shrink-0 flex-col items-end text-xs leading-4 whitespace-nowrap text-muted sm:flex-row large:text-sm large:leading-5 xlarge:text-base xlarge:leading-6"
                >
                  <span suppressHydrationWarning>{lastChecked.date}</span>
                  {lastChecked.ago && (
                    <span suppressHydrationWarning>
                      <span className="hidden sm:inline">・</span>
                      {lastChecked.ago}
                    </span>
                  )}
                </span>
              </span>
            )}

            {/* D-130：チェックした人の表示名。持ち物名の幅を優先し、長い名前は「…」で省く（全体は title で見られる）。
                スマホ・PC で同じ出し方。名前を入力している間は出さない */}
            {checker && !editing && (
              <span className={`${firstLine} min-w-0`}>
                <span
                  id={checkerId}
                  title={checker}
                  className="max-w-20 min-w-0 truncate text-xs text-muted large:max-w-24 large:text-sm xlarge:max-w-28 xlarge:text-base"
                >
                  <span className="sr-only">
                    {item.is_checked
                      ? "チェックした人："
                      : "前回チェックした人："}
                  </span>
                  {checker}
                </span>
              </span>
            )}

            <div ref={menuContainer} data-no-drag className="relative">
              <button
                type="button"
                aria-label={`${shown.name}の操作`}
                // D-134：開いている間に一覧の下の空きを押しても、メニューを閉じるだけにする（AddItemRow）
                data-menu-trigger
                aria-expanded={menuOpen}
                aria-controls={menuId}
                onClick={() => setMenuOpen((open) => !open)}
                // 指で押しやすいよう、押せる範囲を44px四方以上にする（利用者の指示）
                className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 large:min-h-13 xlarge:min-h-15"
              >
                …
              </button>
              {/* SC-07-10 */}
              {menuOpen && (
                <ul
                  ref={menu}
                  id={menuId}
                  className="absolute right-0 z-10 mt-1 w-60 menu py-1 data-up:bottom-full data-up:mt-0 data-up:mb-1"
                >
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSaveAsFavorite(shown);
                      }}
                      className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left press"
                    >
                      <Icon name="save" className="size-5 text-muted" />
                      <span>よく使う項目に保存</span>
                    </button>
                  </li>
                  {/* D-166（利用者が案から選んだ）：項目の名前で空のグループを作る。中へ入れるのは長押しで行う。
                      「未分類」の名前のグループは作れない（V-14）ので、その名前の項目には出さない */}
                  {shown.name !== RESERVED_GROUP_NAME && (
                    <li>
                      <button
                        type="button"
                        // 並べ替え・グループの変更を保存している間は、続けて構成を変えない
                        disabled={sortDisabled}
                        onClick={() => {
                          setMenuOpen(false);
                          onConvertToGroup(item);
                        }}
                        className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left press disabled:opacity-50"
                      >
                        <Icon name="group-add" className="size-5 text-muted" />
                        <span>グループにする</span>
                      </button>
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      onClick={() => deleteItem()}
                      className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-danger press"
                    >
                      <Icon name="trash" />
                      <span>削除</span>
                    </button>
                  </li>
                </ul>
              )}
            </div>
          </div>

          {/* 欄に関係しないエラー（削除・通信の失敗など）は行の下に出す。D-150：入力中は欄を直しているので出さない */}
          {editError !== null && !editing && (
            // D-150（利用者が案から選んだ）：書いた内容のまま行を残し、「もう一度保存」「取り消す」を選んでもらう（D-149 と同じ形）
            <div className={isDragging ? "opacity-0" : ""}>
              <SaveFailedNotice
                id={errorId}
                error={editError}
                retryLabel="もう一度保存"
                onRetry={() => onRetryEdit(item)}
                onDiscard={() => onDiscardEdit(item)}
              />
            </div>
          )}
          {deleteError && editError === null && !editing && (
            // D-150（利用者が案から選んだ）：削除に失敗したら、行を元の位置に戻してその行の下に理由を出す（D-140）。
            // 編集の失敗（SaveFailedNotice）と同じく、名前と左端をそろえ、下の線との間を空ける
            <p
              id={errorId}
              role="alert"
              className={`pb-2 pl-7 text-sm text-danger large:pl-8 xlarge:pl-9 ${isDragging ? "opacity-0" : ""}`}
            >
              {deleteError}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}
