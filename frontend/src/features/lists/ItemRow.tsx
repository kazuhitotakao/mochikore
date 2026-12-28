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
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { trimLikeLaravel } from "@/features/auth/validation";
import { RESERVED_GROUP_NAME } from "@/features/grouping/validation";
import type { PackingListItem } from "@/types/api";
import { ItemNameField } from "./ItemNameField";
import { MemberMark } from "./MemberMark";
import { MemoField } from "./MemoField";
import { splitLastCharacter } from "./nameSplit";
import { SaveFailedNotice } from "./SaveFailedNotice";
import { SwipeDeleteRow, swipeActionsOf } from "./SwipeDeleteRow";
import {
  withUnsavedEdit,
  type ItemEditBody,
  type UnsavedEdit,
} from "./unsavedEdits";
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

// D-141：メモがある行・編集中の行は、チェック欄・前回の日付を、名前の1行目の高さ（「…」と同じ
// 高さ。文字の大きさが小は36px（D-291）、中は44px、大は60px）の中で上下の中央に置き、名前の1行目にそろえる
export const FIRST_LINE =
  "flex shrink-0 items-center h-11 xsmall:h-9 large:h-13 xlarge:h-15";

type Props = {
  item: PackingListItem;
  // D-122・D-244・D-264：前回のチェック（「今日」「2日前」）。一度でもチェックした項目に出す。出さないときは null
  lastChecked?: string | null;
  // D-150：まだ保存できていない名前・メモの編集（保存中・失敗した）。行には書いた内容を出す
  unsavedEdit?: UnsavedEdit;
  // D-150：削除に失敗した理由。行は元の位置に戻っていて、その行の下に出す
  deleteError?: string | null;
  // D-146：チェックを押したとき。表示を変えて保存するのはリストの側（行が隠れても保存と失敗の扱いを続けるため）
  onToggleCheck: (item: PackingListItem) => void;
  // D-150：名前・メモを確定した・削除したとき。保存を待たずに画面を変え、保存と失敗の扱いはリストの側
  // （削除した行は消え、保存中に画面を離れることもあるため）
  onEdit: (item: PackingListItem, body: ItemEditBody) => void;
  onContinueInGroup: (item: PackingListItem) => void;
  onDelete: (item: PackingListItem) => void;
  // D-150：失敗した編集の「もう一度保存」「取り消す」
  onRetryEdit: (item: PackingListItem) => void;
  onDiscardEdit: (item: PackingListItem) => void;
  // SC-07-10・17：「お気に入りに保存」を選んだとき。backToMenu はダイアログを「キャンセル」で閉じたときに
  // この行の「…」を開き直す（D-189）
  onSaveAsFavorite: (item: PackingListItem, backToMenu: () => void) => void;
  // SC-07-28・D-249：「チェックの履歴」を開く（前回のチェックの「3日前」・「…」）。backToMenu は「…」から開いたときに、
  // 閉じたらこの行の「…」を開き直す（D-189）。渡さなければ「3日前」を押せる形にしない
  onShowHistory?: (item: PackingListItem, backToMenu: () => void) => void;
  // D-166：「グループにする」を選んだとき。項目の名前で空のグループを作り、この項目は見出しに変わる
  onConvertToGroup: (item: PackingListItem) => void;
  // D-250：「隠す」を選んだとき。行を一覧から外して下の帯の「隠した項目・グループ」へ移すのはリストの側。渡さなければ出さない
  onHide?: (item: PackingListItem) => void;
  // 並べ替えの保存中は、続けて動かせないようにする
  sortDisabled: boolean;
  // D-254：チェック済みを表示している間に、グループに入れると下（チェック済みの側）に並ぶ項目か、
  // 今グループの上下どちらに並んでいるか。区切りの境目で移す位置の判定に使う（itemSorting の detectItemTarget）
  sinks?: boolean;
  side?: "top" | "bottom";
  // D-295：どの区切り（グループ・未分類の場所）に出しているか（itemSorting の ItemSortData）
  section: string;
  // D-105：左スワイプで「削除」などのボタンを出している行か（D-190）。開けるのは1行だけなので、親が持つ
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
  onContinueInGroup,
  onDelete,
  onRetryEdit,
  onDiscardEdit,
  onSaveAsFavorite,
  onShowHistory,
  onConvertToGroup,
  onHide,
  sortDisabled,
  sinks = false,
  side,
  section,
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
    data: { groupId: item.group_id, section, sinks, side },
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
  const errorId = useId();
  const lastCheckedId = useId();
  const personId = useId();
  // D-130：共同編集のリストで、チェックした人の表示名を出す（自分の分も出す）。
  // D-223（利用者が案から選んだ）：チェックしていない持ち物には、最後に追加した人・名前かメモを変えた人を出す（自分の分も出す）。
  // D-266（利用者が案から選んだ）：前回チェックした人は行に出さず、チェックの履歴で見る（日付は全項目に出すので、
  // 追加・変えた人と同じ所に意味の違う名前を混ぜない）。
  // D-268（利用者の指示）：行には頭文字の丸だけを出し、表示名と操作は丸を押した吹き出し（と読み上げ）で伝える
  const person = item.is_checked
    ? item.checked_by && {
        member: item.checked_by,
        label: `${item.checked_by.display_name}がチェック`,
      }
    : item.edited_by && {
        member: item.edited_by,
        label: `${item.edited_by.display_name}が追加・編集`,
      };
  const [nameHead, nameLast] = splitLastCharacter(shown.name);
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
  // SC-07-10：行の「…」のメニュー（components/RowMenu。まとめて追加のプレビューと共通、D-168）
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // D-141：メモがある行と編集中の行は、チェック欄などを名前の1行目にそろえる。メモがない行は今までどおり
  // 行の上下の中央にそろえ、包む要素も display: contents にして形を変えない
  const hasMemo = shown.memo !== null && !editing;
  const topAligned = editing || hasMemo;
  const firstLine = topAligned ? FIRST_LINE : "contents";
  // D-135・D-153：小14pxと中16pxは行の高さ48pxを保つ。大20pxは行の高さ64px（D-219）。
  // D-141：メモがある行は、名前の1行目を「…」と同じ高さの中央に置く。
  // 小は1行の高さが4px低いので、上の余白を2px足してチェック欄とそろえる
  const nameLine = `cursor-grab wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl ${hasMemo ? "pt-2.5 xsmall:pt-2 large:pt-3 xlarge:pt-4" : ""}`;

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
  function saveEdit(): boolean {
    // D-144：名前もメモも空にして確定したら、名前を保存せずにこの持ち物を削除する（確認なし、D-140）。
    // メモが残っているときは、書いたメモを消さないよう今までどおり名前の必須エラーにする（D-141）
    if (trimLikeLaravel(draft) === "" && normalizeMemo(memoDraft) === null) {
      setEditing(false);
      deleteItem();
      return false;
    }

    // 行に出している内容（保存中・失敗した編集を含む）と比べる
    const renamed = trimLikeLaravel(draft) !== shown.name;
    const memoChanged = normalizeMemo(memoDraft) !== shown.memo;
    // 変わっていなければ送らずに戻す
    if (!renamed && !memoChanged) {
      setEditing(false);
      setError(null);
      return true;
    }

    const invalidName = renamed ? validateItemName(draft) : undefined;
    const invalidMemo = validateMemo(memoDraft);
    if (invalidName || invalidMemo) {
      setErrorField(invalidName ? "name" : "memo");
      setError(invalidName ?? invalidMemo ?? null);
      return false;
    }

    setError(null);
    setEditing(false);
    onEdit(item, {
      ...(renamed && { name: draft }),
      ...(memoChanged && { memo: memoDraft }),
    });
    return true;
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
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) finishName();
    }
    if (event.key === "Escape") cancelEditing();
  }

  function finishName() {
    if (saveEdit() && item.group_id !== null) onContinueInGroup(item);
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

  // SC-07-10：行の「…」の項目。D-190（利用者の指示）：指の端末では「…」を出さず、同じ項目を左スワイプのボタンに並べる。
  // backToMenu は「お気に入りに保存」をキャンセルしたときに「…」を開き直す（D-189）。スワイプから開いたときは開き直さない
  function rowActions(backToMenu: () => void): RowMenuItem[] {
    return [
      // D-249（利用者が案から選んだ）・D-264：前回のチェックがある項目だけ。PC の「…」から開けるようにし、
      // 指の端末では「3日前」を押して開くので、左スワイプのボタンには並べない（swipe なし）
      ...(onShowHistory && lastChecked
        ? [
            {
              key: "history",
              label: "チェックの履歴",
              icon: "history",
              onSelect: () => onShowHistory(shown, backToMenu),
            } satisfies RowMenuItem,
          ]
        : []),
      {
        key: "save",
        // D-270（利用者が案から選んだ）：SC-08 の「お気に入り」のタブとそろえる
        label: "お気に入りに保存",
        icon: "save",
        swipe: {
          label: "保存",
          ariaLabel: `${shown.name}をお気に入りに保存`,
          tone: "muted",
        },
        onSelect: () => onSaveAsFavorite(shown, backToMenu),
      },
      // D-166（利用者が案から選んだ）：項目の名前で空のグループを作る。中へ入れるのは長押しで行う。
      // 「未分類」の名前のグループは作れない（V-14）ので、その名前の項目には出さない
      ...(shown.name !== RESERVED_GROUP_NAME
        ? [
            {
              key: "group",
              label: "グループにする",
              icon: "group-add" as const,
              swipe: {
                label: "グループ",
                ariaLabel: `${shown.name}をグループにする`,
                tone: "brand" as const,
              },
              // 並べ替え・グループの変更を保存している間は、続けて構成を変えない
              disabled: sortDisabled,
              onSelect: () => onConvertToGroup(item),
            },
          ]
        : []),
      // D-250（利用者が案から選んだ）：左スワイプでは削除のすぐ前に置く。項目は消さず、下の帯の「隠した項目・グループ」から再表示できる
      ...(onHide
        ? [
            {
              key: "hide",
              label: "隠す",
              icon: "eye-off",
              swipe: {
                label: "隠す",
                ariaLabel: `${shown.name}を隠す`,
                tone: "deep",
              },
              onSelect: () => onHide(item),
            } satisfies RowMenuItem,
          ]
        : []),
      {
        key: "delete",
        label: "削除",
        icon: "trash",
        danger: true,
        swipe: {
          label: "削除",
          ariaLabel: `${shown.name}を削除`,
          tone: "danger",
        },
        onSelect: () => deleteItem(),
      },
    ];
  }

  return (
    // SC-07-9・D-03（利用者の指示で変更）：行のどこをつかんでも上下に動かせる。
    // チェック・名前の入力欄・「…」から始めた操作は、並べ替えにしない（components/dragSensors）
    <li
      ref={setRowRef}
      {...attributes}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる。
      // D-216：動かしている行の元の場所（収まる場所）は点線の枠を出さず、空のすき間だけにする（SC-05 のカードとそろえる、利用者の指示）
      className={`flex cursor-grab touch-pan-y touch-pinch-zoom flex-col border-b border-line-soft bg-background select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isDragging ? "opacity-0" : ""}`}
    >
      {/* D-105：「…」の「削除」と同じく、確認なしで削除する（押した時点で確定、D-140。戻すのは画面下の通知の「元に戻す」、D-255）。
          D-190：指の端末では「…」の項目を全部ボタンにして並べる（長く引いて離したときは削除）。
          名前の入力中・メニューを開いている間・並べ替えの保存中・ドラッグ中は横に引かない */}
      <SwipeDeleteRow
        open={swipeOpen}
        onOpenChange={onSwipeOpenChange}
        disabled={sortDisabled || editing || menuOpen || active !== null}
        actions={swipeActionsOf(rowActions(() => {}))}
        contentClassName="flex flex-col gap-1 bg-background"
      >
        {/* 行の高さは「…」の高さ（文字の大きさが小は36px、中は44px、大は60px、D-135・D-153）に、上下2pxずつの余白を
            足したもの（40・48・64px、D-219）。D-291（利用者が案から選んだ）：小は一度に多くの項目が見えるよう低くする。D-190：指の端末では「…」を出さないので、行そのものにその高さを持たせる */}
        <div
          className={`flex min-h-12 gap-2 py-0.5 xsmall:min-h-10 large:min-h-14 xlarge:min-h-16 ${topAligned ? "items-start" : "items-center"} ${isDragging ? "opacity-0" : ""}`}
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
                person && !editing && personId,
                errorId,
              ]
                .filter(Boolean)
                .join(" ")}
              // D-146：押した瞬間に表示を変え、保存は裏で送る（ListDetail）
              onChange={() => onToggleCheck(item)}
              // D-135・D-153：文字の大きさが「中」「大」のときは、チェック欄も大きくする（20・24・28px）。
              // D-274：押せる範囲は check-tap で44px四方に広げる（見た目は変えない）。
              // D-291：小は隣の行と重ならないよう、高さを行と同じ40pxにする
              className="check-tap size-5 shrink-0 xsmall:after:h-10 large:size-6 xlarge:size-7"
            />
          </span>
          {editing ? (
            // D-141：名前の欄の下にメモの欄。名前の欄は1行目の高さ（中は44px）の中央に置き、チェック欄・「…」とそろえる
            <div
              ref={editRef}
              className="min-w-0 flex-1 pt-1 pb-2 xsmall:pt-0 large:pt-1.5 xlarge:pt-2.5"
            >
              {/* 追加欄（AddItemRow）と同じく、手入力する欄なのでブラウザに自動入力が不要なことを伝える */}
              <ItemNameField
                {...focusOnTapProps}
                ref={nameFieldRef}
                value={draft}
                maxChars={ITEM_NAME_MAX_LENGTH}
                autoComplete="off"
                aria-label="項目名"
                aria-invalid={Boolean(error) && errorField === "name"}
                aria-describedby={errorId}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                }}
                onKeyDown={handleKeyDown}
                onEnterKey={finishName}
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
                autoComplete="off"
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
              {person ? (
                // D-268（利用者の指示）：共同編集の行は、項目名のすぐ右に人ごとの色の頭文字の丸だけを置く（表示名の行を
                // 足さず、個人用のリストと同じ高さにする）。丸は名前の文字の流れに置き、長い名前は折り返して最後の行の
                // 続きに出す。名前の最後の1文字と丸の場所（空き）を折り返さないまとまりにし、丸はその空きの上に戻して
                // 重ねるので、丸だけが次の行へ回らない。ボタンの中にボタンは置けないので、名前は押せる文字にして丸と並べ、
                // 空きを押しても編集を始める
                <div onClick={() => startEditing("name")} className={nameLine}>
                  <span
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      if (!event.repeat) startEditing("name");
                    }}
                    className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {nameHead}
                    <span className="whitespace-nowrap">
                      {nameLast}
                      {/* 丸の場所：名前との間6pxと丸の幅 */}
                      <span className="inline-block w-6 large:w-6.5" />
                    </span>
                  </span>
                  <MemberMark
                    id={personId}
                    member={person.member}
                    label={person.label}
                    // 行の高さを変えないよう行の上端にそろえ（align-top）、文字の字面の真ん中まで下げる（小2px・中4px・大5px）
                    className="top-1 -ml-4.5 size-4.5 align-top text-[0.6875rem] xsmall:top-0.5 large:top-1.25 large:-ml-5 large:size-5 large:text-xs"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => startEditing("name")}
                  className={`block w-full text-left ${nameLine}`}
                >
                  {shown.name}
                </button>
              )}
              {hasMemo && (
                // D-141：名前のすぐ下に、名前と左端をそろえて小さめの薄い文字で出す。改行はそのまま、長くても全文を出す。
                // 押すとメモの欄にカーソルを入れて編集する
                <button
                  type="button"
                  id={memoId}
                  onClick={() => startEditing("memo")}
                  className="block w-full cursor-grab pb-2.5 text-left text-sm whitespace-pre-wrap text-muted wrap-break-word xsmall:pb-1.5 xsmall:text-xs large:pb-3 large:text-base xlarge:pb-4 xlarge:text-lg"
                >
                  <span className="sr-only">メモ：</span>
                  {shown.memo}
                </button>
              )}
            </div>
          )}
          {/* D-122・D-244・D-264：名前の右に前回のチェック（「今日」「2日前」）を小さく出す。
                名前を入力している間は、入力欄を広く使うので出さない。
                サーバーとブラウザで日付の境目がずれても、ブラウザの表示を使う */}
          {lastChecked && !editing && (
            <span className={firstLine}>
              {onShowHistory ? (
                // SC-07-28・D-249（利用者が案から選んだ）：押すと「チェックの履歴」を開く。押せる範囲は44px四方にする（D-73。小は高さだけ40px、D-291）。
                // 名前と同じく、ここをつかんでも並べ替えられる
                <button
                  type="button"
                  aria-label={`前回のチェック：${lastChecked}。チェックの履歴`}
                  aria-haspopup="dialog"
                  onClick={() => onShowHistory(shown, () => {})}
                  className="tap-target shrink-0 cursor-grab rounded text-xs whitespace-nowrap text-muted hover:text-foreground xsmall:after:h-10 large:text-sm xlarge:text-base"
                >
                  <span id={lastCheckedId}>
                    <span className="sr-only">前回のチェック：</span>
                    <span suppressHydrationWarning>{lastChecked}</span>
                  </span>
                </button>
              ) : (
                <span
                  id={lastCheckedId}
                  className="shrink-0 text-xs whitespace-nowrap text-muted large:text-sm xlarge:text-base"
                >
                  <span className="sr-only">前回のチェック：</span>
                  <span suppressHydrationWarning>{lastChecked}</span>
                </span>
              )}
            </span>
          )}

          <RowMenu
            label={`${shown.name}の操作`}
            open={menuOpen}
            onOpenChange={setMenuOpen}
            // 押せる範囲は44px四方以上にする（利用者の指示）。行の高さは文字の大きさに合わせる（D-135。小は36px、D-291）
            triggerClassName="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 xsmall:min-h-9 large:min-h-13 xlarge:min-h-15"
            hideOnTouch
            items={rowActions(() => setMenuOpen(true))}
          />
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
      </SwipeDeleteRow>
    </li>
  );
}
