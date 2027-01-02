"use client";

import { useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/Icon";
import { RowMenu } from "@/components/RowMenu";
import { trimLikeLaravel } from "@/features/auth/validation";
import { validateGroupName } from "@/features/grouping/validation";
import { HiddenMark } from "@/features/lists/HiddenMark";
import { FIRST_LINE } from "@/features/lists/ItemRow";
import {
  allItems,
  mapItems,
  removeItem,
  updateGroup,
} from "@/features/lists/previewDraft";
import {
  PreviewList,
  type PreviewLook,
  type PreviewRow,
} from "@/features/lists/PreviewList";
import { RenameField } from "@/features/lists/RenameField";
import { MAX_PASTED_ITEMS } from "@/features/lists/pasteText";
import type { PhotoReadingItem } from "@/types/api";
import { ItemFields } from "./ItemFields";
import {
  addItem,
  groupFromItem,
  itemFromGroup,
  selectionOf,
  toggleGroup,
  toggleItem,
  type ReviewGroup,
  type ReviewItem,
} from "./reviewDraft";
import {
  groupNoteOf,
  noteOf,
  type ReviewPlan,
  type TargetList,
} from "./reviewMarks";

// V-51：一度に登録できる項目の数は、まとめて追加と同じ
const TOO_MANY_ITEMS_MESSAGE = `一度に追加できるのは${MAX_PASTED_ITEMS}件までです。`;

// 見た目は SC-07 とそろえる：見出しの帯は本文より左右に8pxずつ広く、グループの中の項目は1段右
const LOOK: PreviewLook = {
  list: "gap-4",
  group: "",
  head: "-mx-2",
  headRow: "px-2 large:min-h-13 xlarge:min-h-15",
  groupItems: "pl-7",
  ungrouped: "",
};
// 行の高さと文字は、SC-07 の「…」の「文字の大きさ」に合わせる（ItemRow と同じ、D-135・D-153・D-291）
const ROW =
  "flex min-h-12 gap-2 py-0.5 xsmall:min-h-10 large:min-h-14 xlarge:min-h-16";
const NAME_TEXT = "wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl";
const NOTE_TEXT =
  "text-sm wrap-break-word xsmall:text-xs large:text-base xlarge:text-lg";
const NOTED_TOP = "pt-2.5 xsmall:pt-2 large:pt-3 xlarge:pt-4";
const NOTED_BOTTOM = "pb-2.5 xsmall:pb-1.5 large:pb-3 xlarge:pb-4";

/** 項目を足す欄を開いている所。groupId が null なら一覧の最後（未分類） */
export type AddingTo = { groupId: number | null };

type ListProps = ComponentProps<typeof PreviewList<ReviewItem, ReviewGroup>>;

type Props = Pick<
  ListProps,
  | "draft"
  | "onSort"
  | "disabled"
  | "openKey"
  | "onOpenKeyChange"
  | "editingKey"
  | "onEditingKeyChange"
  | "onDraggingChange"
  | "onError"
  | "onDeleteGroup"
> & {
  // 追加する先のリスト。新しいリストを作るときは null
  list: TargetList | null;
  // 行の印と、今ある項目を使う行（SC-22-8、D-307）
  plan: ReviewPlan;
  // 項目・グループを直す・足す・消す（印が変わった行は、呼ぶ側が始めの状態に戻す、SC-22-8）
  onEdit: ListProps["onChange"];
  // 選ぶ・外すだけ
  onSelect: ListProps["onChange"];
  addingTo: AddingTo | null;
  onAddingToChange: (target: AddingTo | null) => void;
};

/**
 * SC-22-7〜9：読み取った項目の一覧。並べ替え・スワイプ・「…」は、まとめて追加のプレビュー（SC-07-26）と同じ部品
 * （PreviewList）を使い、ここは選ぶ丸・名前とメモ・同じ項目の印・手入力だけを持つ
 */
export function ReviewList({
  draft,
  list,
  plan,
  onEdit,
  onSelect,
  addingTo,
  onAddingToChange,
  disabled,
  editingKey,
  onEditingKeyChange,
  ...rest
}: Props) {
  // メモを押して直し始めたか（そのときは、メモの欄にカーソルを置く）
  const [startsInMemo, setStartsInMemo] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // 欄を閉じた後、開いた元のボタンへカーソルを戻す。パソコンで、Enter・Esc で閉じたときだけ（SC-07-13 と同じ）。
  // 指の端末では、キーボードを下げるだけにする
  function returnFocus(key: string, byKeyboard: boolean) {
    if (!byKeyboard || window.matchMedia("(pointer: coarse)").matches) return;
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector<HTMLElement>(`[data-opens-fields="${key}"]`)
        ?.focus();
    });
  }

  // 足す欄を開く。押した操作の中で欄まで描き、欄が自分でカーソルを置く（スマホでキーボードを出すため）
  function openAddFields(target: AddingTo) {
    // 前の欄が理由を出して残っている（確定できなかった）ときは、書いた文字を捨てずに、その欄へ戻す
    const open = listRef.current?.querySelector<HTMLElement>(
      "[data-add-fields] textarea",
    );
    if (open) {
      open.focus();
      return;
    }
    flushSync(() => onAddingToChange(target));
  }

  function saveItem(target: ReviewItem, { name, memo }: PhotoReadingItem) {
    if (name === target.name && memo === target.memo) return null;
    onEdit((current) =>
      mapItems(current, (item) =>
        item.id === target.id ? { ...item, name, memo } : item,
      ),
    );
    return null;
  }

  function renderItem(item: ReviewItem, row: PreviewRow) {
    const key = `item-${item.id}`;
    const note = noteOf(item, plan);
    const noteId = `photo-item-note-${item.id}`;
    const noted = item.memo !== null || note !== null;
    const startEditing = (inMemo: boolean) => {
      setStartsInMemo(inMemo);
      row.startEditing();
    };
    return (
      <div
        className={`${ROW} ${row.editing || noted ? "items-start" : "items-center"}`}
      >
        <span className={row.editing || noted ? FIRST_LINE : "contents"}>
          <button
            type="button"
            data-no-drag
            aria-pressed={item.selected}
            aria-label={`${item.name}を選ぶ`}
            aria-describedby={note === null ? undefined : noteId}
            disabled={disabled}
            onClick={() => onSelect((current) => toggleItem(current, item.id))}
            className="check-tap flex shrink-0 rounded-full xsmall:after:h-10"
          >
            <IncludeMark selected={item.selected} />
          </button>
        </span>
        {row.editing ? (
          <ItemFields
            initial={item}
            initialFocus={startsInMemo ? "memo" : "name"}
            nameLabel="項目名"
            memoLabel="メモ"
            onCommit={(edited) => saveItem(item, edited)}
            // D-144：名前もメモも空にして確定したら、その行を消す
            onEmpty={() => onEdit((current) => removeItem(current, item.id))}
            onClose={(byKeyboard) => {
              onEditingKeyChange(null);
              returnFocus(key, byKeyboard);
            }}
          />
        ) : (
          <div className="min-w-0 flex-1">
            <button
              type="button"
              data-opens-fields={key}
              disabled={disabled}
              onClick={() => startEditing(false)}
              className={`block w-full cursor-grab text-left ${NAME_TEXT} ${noted ? NOTED_TOP : ""} ${item.selected ? "" : "text-muted"}`}
            >
              {item.name}
              {note?.hidden && <HiddenMark />}
              <span className="sr-only">（名前を変更）</span>
            </button>
            {item.memo !== null && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => startEditing(true)}
                className={`block w-full cursor-grab text-left whitespace-pre-wrap text-muted ${NOTE_TEXT} ${note === null ? NOTED_BOTTOM : ""}`}
              >
                <span className="sr-only">メモ：</span>
                {item.memo}
              </button>
            )}
            {note !== null && (
              <p
                id={noteId}
                className={`${NOTE_TEXT} ${note.outcome ? "text-brand" : "text-muted"} ${NOTED_BOTTOM}`}
              >
                {note.text}
              </p>
            )}
          </div>
        )}
        <RowMenu
          {...row.menu}
          triggerClassName="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 xsmall:min-h-9 large:min-h-13 xlarge:min-h-15"
        />
      </div>
    );
  }

  function renderGroup(group: ReviewGroup, row: PreviewRow) {
    const key = `group-${group.id}`;
    const state = selectionOf(group.items, plan.marks);
    const note = groupNoteOf(group.name, list);
    return (
      <>
        {state === null ? (
          // 選べる項目がないグループには丸を出さない。名前の位置は変えない
          <span className="size-5 shrink-0" />
        ) : (
          <button
            type="button"
            data-no-drag
            aria-pressed={state === "some" ? "mixed" : state === "all"}
            aria-label={`「${group.name}」の項目をまとめて選ぶ`}
            disabled={disabled}
            onClick={() =>
              onSelect((current) => toggleGroup(current, group.id, plan.marks))
            }
            className="check-tap flex shrink-0 rounded-full"
          >
            <IncludeMark
              selected={state === "all"}
              partial={state === "some"}
            />
          </button>
        )}
        <span className="flex min-w-0 flex-1 flex-col py-1">
          {row.editing ? (
            <RenameField
              label="グループ名"
              name={group.name}
              className="font-bold large:min-h-10 large:text-lg xlarge:text-xl"
              validate={(value) =>
                validateGroupName(
                  value,
                  draft.groups
                    .filter((other) => other.id !== group.id)
                    .map((other) => other.name),
                )
              }
              onCommit={(value) => {
                onEditingKeyChange(null);
                onEdit((current) =>
                  updateGroup(current, group.id, (target) => ({
                    ...target,
                    name: trimLikeLaravel(value),
                  })),
                );
              }}
            />
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={row.startEditing}
              className={`cursor-grab py-1 text-left font-bold ${NAME_TEXT}`}
            >
              {group.name}
              <span className="sr-only">（名前を変更）</span>
            </button>
          )}
          {note.length > 0 && (
            <span className={`-mt-1 pb-1 text-muted ${NOTE_TEXT}`}>
              {note.map((phrase) => (
                <span key={phrase} className="inline-block">
                  {phrase}
                </span>
              ))}
            </span>
          )}
        </span>
        <button
          type="button"
          data-no-drag
          data-opens-fields={key}
          aria-label={`「${group.name}」に項目を追加`}
          disabled={disabled}
          onClick={() => openAddFields({ groupId: group.id })}
          className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-brand press-soft hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
        >
          <Icon name="plus" className="size-5" />
        </button>
        <RowMenu
          {...row.menu}
          className="-mr-2 shrink-0"
          triggerClassName="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted press-soft hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
        />
      </>
    );
  }

  // 指やマウスで動かしている間に浮かせる行（SC-07 と同じ形）
  function renderDragged(item: ReviewItem) {
    return (
      <div className={`${ROW} items-center pl-1.5`}>
        <IncludeMark selected={item.selected} />
        <span
          className={`min-w-0 flex-1 ${NAME_TEXT} ${item.selected ? "" : "text-muted"}`}
        >
          {item.name}
          {item.memo !== null && (
            <span
              className={`block whitespace-pre-wrap text-muted ${NOTE_TEXT}`}
            >
              {item.memo}
            </span>
          )}
        </span>
      </div>
    );
  }

  // SC-22-9：項目を足す欄。足した項目は選んだ状態で並ぶので、左の丸も選んだ形にする（押せない）
  function renderAddFields(groupId: number | null, groupName: string | null) {
    const target = groupName === null ? "" : `「${groupName}」に`;
    return (
      <div
        data-add-fields
        className={`${ROW} items-start ${groupId === null ? "" : "pl-7"}`}
      >
        <span className={FIRST_LINE}>
          <IncludeMark selected />
        </span>
        <ItemFields
          repeats
          nameLabel={`${target}追加する項目名`}
          memoLabel={`${target}追加する項目のメモ`}
          onCommit={(item) => {
            if (allItems(draft).length >= MAX_PASTED_ITEMS) {
              return TOO_MANY_ITEMS_MESSAGE;
            }
            onEdit((current) => addItem(current, groupId, item));
            return null;
          }}
          onEmpty={() => {}}
          onClose={(byKeyboard) => {
            onAddingToChange(null);
            returnFocus(
              groupId === null ? "ungrouped" : `group-${groupId}`,
              byKeyboard,
            );
          }}
        />
      </div>
    );
  }

  return (
    <div ref={listRef}>
      <PreviewList<ReviewItem, ReviewGroup>
        {...rest}
        draft={draft}
        onChange={onEdit}
        disabled={disabled}
        editingKey={editingKey}
        onEditingKeyChange={onEditingKeyChange}
        toGroup={groupFromItem}
        toItem={itemFromGroup}
        look={LOOK}
        renderItem={renderItem}
        renderGroup={renderGroup}
        renderDragged={renderDragged}
        renderGroupFoot={(group) =>
          addingTo?.groupId === group.id &&
          renderAddFields(group.id, group.name)
        }
        ungroupedFoot={
          <div data-slide-key="ungrouped-foot">
            {addingTo?.groupId === null ? (
              renderAddFields(null, null)
            ) : (
              <button
                type="button"
                data-opens-fields="ungrouped"
                disabled={disabled}
                onClick={() => openAddFields({ groupId: null })}
                className={`${ROW} w-full items-center rounded-lg text-left text-faint press ${NAME_TEXT}`}
              >
                <Icon name="plus" className="size-5" />
                項目を追加…
              </button>
            )}
          </div>
        }
      />
    </div>
  );
}

// D-312：追加する項目の印。最初から選んだ行が並ぶので、ほかの画面の「✓」の丸（SelectMark）だと、もう済んだ項目に
// 見える。選んだ行は丸の中の点、グループの一部だけは「−」、外した行は空の丸にする（色だけで示さない）
function IncludeMark({
  selected,
  partial = false,
}: {
  selected: boolean;
  partial?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${
        selected || partial ? "border-brand" : "border-line-strong"
      }`}
    >
      {selected ? (
        <span className="size-2.5 rounded-full bg-brand" />
      ) : (
        partial && <span className="h-0.5 w-2 rounded-full bg-brand" />
      )}
    </span>
  );
}
