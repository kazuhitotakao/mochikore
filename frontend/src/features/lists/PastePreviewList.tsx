"use client";

import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  useDndContext,
  useDroppable,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { LimitedInput } from "@/components/LimitedInput";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { trimLikeLaravel } from "@/features/auth/validation";
import { validateGroupName } from "@/features/grouping/validation";
import { CombineTargetFrame, DragInsertionMark } from "./dragMarks";
import {
  detectPreviewSortTarget,
  groupIdOfSection,
  isSectionId,
  restrictToScrollArea,
  restrictToVerticalAxis,
  screenReaderInstructions,
  sectionId,
  useItemSortSensors,
} from "./itemSorting";
import {
  allItems,
  combineItems,
  dropGroup,
  groupOfItem,
  makeGroup,
  moveGroup,
  moveItem,
  removeItem,
  renameGroup,
  renameItem,
  reorderItem,
  type PasteDraft,
  type PasteGroup,
  type PasteItem,
} from "./pasteDraft";
import { UNGROUPED_NAME } from "./pasteText";
import {
  SwipeDeleteRow,
  swipeActionsOf,
  useSwipeOpenRow,
} from "./SwipeDeleteRow";
import { useCombineDwell } from "./useCombineDwell";
import {
  animateLayoutChangesAfterDrop,
  useSlideOnRegroup,
} from "./useSlideOnRegroup";
import { ITEM_NAME_MAX_LENGTH } from "./validation";

// 持ち上げた行を一覧の枠の中に留め、端に近づけたら枠の中をスクロールする（ダイアログの外へ出さない）
const DRAG_MODIFIERS = [restrictToVerticalAxis, restrictToScrollArea];

// 「…」を開いている行・名前を変えている行の印。項目とグループの番号は重ならないが、種類も付けて見分ける
export function itemKey(id: number): string {
  return `i${id}`;
}

export function groupKey(id: number): string {
  return `g${id}`;
}

type Props = {
  draft: PasteDraft;
  // 構成を変える。並べ替えの途中は続けて呼ぶので、今の構成から作り直す形で渡す
  onChange: (update: (current: PasteDraft) => PasteDraft) => void;
  // 今あるグループの名前（「今あるグループに追加」と出す）
  groupNames: readonly string[];
  // D-163：チェック済みの印のある項目があるときだけ、項目の行に四角を出す。keep のときだけ印の行にチェックを付ける
  showSquares: boolean;
  keep: boolean;
  // 追加している間は動かせず、操作も押せない
  disabled: boolean;
  openKey: string | null;
  onOpenKeyChange: (key: string | null) => void;
  editingKey: string | null;
  onEditingKeyChange: (key: string | null) => void;
  // 行を動かし始めた・終えた（ダイアログが、動かしている間の Esc で閉じないように）
  onDraggingChange: (dragging: boolean) => void;
  // 行の操作ができなかった理由（同じ名前のグループがあるなど）。ダイアログの下に出す
  onError: (message: string) => void;
  // D-168：グループを中の項目ごと削除する（見出しの左スワイプ・「…」の「削除」）。確認はダイアログが出す（SC-07 と同じ）。
  // D-189：「…」から選んだときは、確認の「キャンセル」でその「…」を開き直す
  onDeleteGroup: (group: PasteGroup, fromMenu: boolean) => void;
};

/**
 * SC-07-26・D-165（利用者が案から選んだ）：まとめて追加のプレビュー。SC-07 と同じく、グループが上・未分類が下。
 * SC-07 と同じように、行を長押し（パソコンは押したまま動かす）で並べ替え・別のグループへ移し、見出しを動かすとグループごと動く。
 * 未分類の項目の真ん中に重ねて0.5秒待つと、重ねられた項目の名前のグループになる（D-111・D-152）。
 * D-168（利用者の指示）：SC-07 と同じ操作感にする。行の「…」は SC-07 と同じメニュー（components/RowMenu）、
 * スマホの左スワイプで削除（SwipeDeleteRow）、重ねる待ち時間（useCombineDwell）と印（dragMarks）も SC-07 と共通の部品を使う
 */
export function PastePreviewList({
  draft,
  onChange,
  groupNames,
  showSquares,
  keep,
  disabled,
  openKey,
  onOpenKeyChange,
  editingKey,
  onEditingKeyChange,
  onDraggingChange,
  onError,
  onDeleteGroup,
}: Props) {
  const dndId = useId();
  const sensors = useItemSortSensors();
  const listRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  // 動かし始めたときの構成。外へ離した・Esc でやめたときに戻す
  const beforeDrag = useRef<PasteDraft | null>(null);
  // D-111・D-152：重ねている相手（0.5秒待った後）。SC-07 と共通（D-168）
  const {
    combineTargetId,
    combineTargetRef,
    handleDragMove,
    resetCombineTarget,
  } = useCombineDwell();
  // D-105：左スワイプで「削除」を出している行（1行だけ）
  const { swipeProps } = useSwipeOpenRow();
  // 動かしている行が別のグループ（未分類も）へ入ったとき、ずれた行・見出し・「未分類」の字を跳ばさずに滑らせる
  // （境目でガタガタに見えた、利用者の報告）。対象は data-slide-key を付けた要素
  const slideNextChange = useSlideOnRegroup(listRef, activeId !== null, draft);
  // 操作で未分類の下などへ移した行を、描いた後に見える所まで動かす
  const revealKey = useRef<string | null>(null);

  useEffect(() => {
    const key = revealKey.current;
    if (key === null) return;
    revealKey.current = null;
    listRef.current
      ?.querySelector(`[data-paste-key="${key}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [draft]);

  const items = allItems(draft);
  const draggingItem =
    typeof activeId === "number"
      ? (items.find((item) => item.id === activeId) ?? null)
      : null;
  const draggingGroup = activeId !== null && isSectionId(activeId);

  function change(
    update: (current: PasteDraft) => PasteDraft,
    reveal?: string,
  ) {
    if (reveal) revealKey.current = reveal;
    onChange(update);
  }

  function handleDragStart({ active }: DragStartEvent) {
    beforeDrag.current = draft;
    onOpenKeyChange(null);
    onDraggingChange(true);
    setActiveId(active.id);
  }

  // 別のグループ（未分類も）へ入った時点で、その中へ移す。同じグループの中は、周りの行をずらして見せる
  function handleDragOver({ active, over }: DragOverEvent) {
    if (isSectionId(active.id) || !over || over.id === active.id) return;
    // 項目のない未分類（置き場所の枠）の上では、まだ移さない。枠に色を付けるだけにして、離したときに移す。
    // 入った時点で移すと、枠の上に行が入って「枠に入れたいのに、その上に追加される」ように見えた（利用者の報告）。
    // 枠を消して入れ替えると、境目で枠が消えたり出たりしてガタガタに見えた（同じく利用者の報告）
    if (over.id === sectionId(null)) return;
    const itemId = Number(active.id);
    const dragged = active.rect.current.translated;
    onChange((current) => {
      const from = groupOfItem(current, itemId);
      const to = isSectionId(over.id)
        ? groupIdOfSection(over.id)
        : groupOfItem(current, Number(over.id));
      if (from === undefined || to === undefined || from === to) return current;
      const target =
        to === null
          ? current.ungrouped
          : (current.groups.find((group) => group.id === to)?.items ?? []);
      let index = target.length;
      if (!isSectionId(over.id)) {
        // 相手の行の真ん中より下なら、相手の後ろに入れる
        const below =
          dragged !== null &&
          dragged.top + dragged.height / 2 >
            over.rect.top + over.rect.height / 2;
        index =
          target.findIndex((item) => item.id === over.id) + (below ? 1 : 0);
      }
      return moveItem(current, itemId, to, index);
    });
  }

  function clearDragState() {
    resetCombineTarget();
    beforeDrag.current = null;
    onDraggingChange(false);
    setActiveId(null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    const combineWith = isSectionId(active.id)
      ? null
      : combineTargetRef.current;
    const original = beforeDrag.current;
    clearDragState();
    if (combineWith !== null) {
      // 新しいグループは、重ねられた項目の番号を引き継ぐ
      change(
        (current) => combineItems(current, Number(active.id), combineWith),
        groupKey(combineWith),
      );
      return;
    }
    // 一覧の外で離したときは、動かす前に戻す
    if (!over) {
      if (original) onChange(() => original);
      return;
    }
    if (isSectionId(active.id)) {
      const from = groupIdOfSection(active.id);
      const to = isSectionId(over.id) ? groupIdOfSection(over.id) : null;
      if (from !== null && to !== null && from !== to) {
        onChange((current) => moveGroup(current, from, to));
      }
      return;
    }
    // 置き場所の枠の上で離した。ここで未分類へ移し、上へ詰まる「未分類」の字は滑らせる
    if (over.id === sectionId(null)) {
      const itemId = Number(active.id);
      slideNextChange(itemKey(itemId));
      onChange((current) =>
        moveItem(current, itemId, null, current.ungrouped.length),
      );
      return;
    }
    if (!isSectionId(over.id) && over.id !== active.id) {
      onChange((current) =>
        reorderItem(current, Number(active.id), Number(over.id)),
      );
    }
  }

  function handleDragCancel() {
    const original = beforeDrag.current;
    clearDragState();
    if (original) onChange(() => original);
  }

  function nameOf(id: UniqueIdentifier): string {
    if (isSectionId(id)) {
      const groupId = groupIdOfSection(id);
      return groupId === null
        ? "「未分類」"
        : `「${draft.groups.find((group) => group.id === groupId)?.name ?? ""}」`;
    }
    return items.find((item) => item.id === id)?.name ?? "";
  }

  // 画面読み上げで伝える文（dnd-kit の既定は英語なので、日本語にする）
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)}を持ち上げました。`,
    onDragOver: ({ active, over }) =>
      over && over.id !== active.id
        ? `${nameOf(active.id)}を${nameOf(over.id)}の所へ動かしています。`
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)}を置きました。`
        : `${nameOf(active.id)}を元の位置に戻しました。`,
    onDragCancel: ({ active }) =>
      `${nameOf(active.id)}の並べ替えをやめました。`,
  };

  // SC-07 と同じく、名前を押したらその場で入力欄にする。スマホでキーボードを出すため、
  // 欄を描いてから（flushSync）押した操作の中でカーソルを置く。続きを書けるよう、カーソルは文の最後
  function startEditing(key: string) {
    flushSync(() => {
      onOpenKeyChange(null);
      onEditingKeyChange(key);
    });
    const field = listRef.current?.querySelector<HTMLInputElement>(
      `[data-paste-key="${key}"] input`,
    );
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  // グループの名前は入力欄が確かめてから渡す（SC-07 と同じく、空・「未分類」・同じ名前はエラー、V-14）
  function commitRename(key: string, value: string) {
    const name = trimLikeLaravel(value);
    onEditingKeyChange(null);
    const id = Number(key.slice(1));
    if (key.startsWith("g")) {
      change((current) => renameGroup(current, id, name));
      return;
    }
    // SC-07 の D-144 と同じく、空にして確定したらその行を外す
    change((current) =>
      name === "" ? removeItem(current, id) : renameItem(current, id, name),
    );
  }

  // 「…」のメニューを開いている行（1行だけ）。メニューを閉じるのは RowMenu（外を押す・Esc・選んだとき）
  function menuProps(key: string) {
    return {
      menuOpen: openKey === key,
      onMenuOpenChange: (open: boolean) => onOpenKeyChange(open ? key : null),
    };
  }

  // D-165（利用者の指示）：移す操作（グループから外す・別のグループへ入れる）は長押しで動かすだけにし、
  // 「…」には長押しではできない操作だけを置く。D-168（利用者の指示）：SC-07 と同じアイコン付きのメニューで、
  // 「外す」は「削除」にする（SC-07-10 と同じく赤い字とごみ箱）
  function renderItem(item: PasteItem, group: PasteGroup | null) {
    const key = itemKey(item.id);
    const remove = () => change((current) => removeItem(current, item.id));
    const menuItems: RowMenuItem[] = [
      // 「未分類」の名前のグループは作れない（V-14）ので、その名前の項目には出さない（SC-07 と同じ）
      ...(item.name !== UNGROUPED_NAME
        ? [
            {
              key: "group",
              label: "グループにする",
              icon: "group-add" as const,
              // D-190：指の端末では「…」を出さず、左スワイプのボタンに並べる（削除は右端、PreviewItemRow）
              swipe: {
                label: "グループ",
                ariaLabel: `${item.name}をグループにする`,
                tone: "brand" as const,
              },
              onSelect: () => {
                // D-167：SC-07 と同じく、プレビューに同じ名前のグループがあれば作らずに理由を出す（V-14）
                const invalid = validateGroupName(
                  item.name,
                  draft.groups.map((other) => other.name),
                );
                if (invalid) {
                  onError(invalid);
                  return;
                }
                change(
                  (current) => makeGroup(current, item.id),
                  groupKey(item.id),
                );
              },
            },
          ]
        : []),
      {
        key: "delete",
        label: "削除",
        icon: "trash",
        danger: true,
        onSelect: remove,
      },
    ];
    return (
      <PreviewItemRow
        key={item.id}
        item={item}
        groupId={group?.id ?? null}
        showSquare={showSquares}
        keep={keep}
        disabled={disabled}
        combineTarget={combineTargetId === item.id}
        {...menuProps(key)}
        menuItems={menuItems}
        {...swipeProps(key)}
        onDelete={remove}
        editing={editingKey === key}
        onStartEditing={() => startEditing(key)}
        onCommitRename={(value) => commitRename(key, value)}
      />
    );
  }

  const hasGroups = draft.groups.length > 0;

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={detectPreviewSortTarget}
      // 未分類の欄の大きさが動かしている間に変わるので、移動先として測り直す（SC-07 と同じ）
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      modifiers={DRAG_MODIFIERS}
      accessibility={{ announcements, screenReaderInstructions }}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <MeasureOnRegroup draft={draft} dragging={draggingItem !== null} />
      <div
        ref={listRef}
        // D-167（利用者の指示）：ダイアログの大きさは変えず、残りの高さをこの一覧が使う。中身が増減しても、
        // 縦のスクロールバーが出入りしても幅が変わらないよう、スクロールバーの場所をいつも空けておく。
        // Chrome の scroll anchoring は切る（overflow-anchor）：一覧がスクロールしているときに項目を別のグループへ移すと、
        // 見えている行を保とうとして1行分スクロールし直し、指の下が元のグループに戻って移し直す、を止まらずに繰り返した
        // （画面が描き直しの上限を超えて止まり、共通のエラー画面が出た。利用者の報告）。
        // relative は、滑らせる行の位置を測る基準にするため（useSlideOnRegroup）
        className="relative flex min-h-24 flex-1 flex-col overflow-y-auto overscroll-contain rounded-xl border border-line p-1 scrollbar-gutter-stable [overflow-anchor:none]"
      >
        <SortableContext
          items={draft.groups.map((group) => sectionId(group.id))}
          strategy={verticalListSortingStrategy}
        >
          {draft.groups.map((group) => {
            const key = groupKey(group.id);
            return (
              <PreviewGroupSection
                key={group.id}
                group={group}
                label={
                  groupNames.includes(group.name)
                    ? "今あるグループに追加"
                    : "新しいグループ"
                }
                disabled={disabled}
                {...menuProps(key)}
                {...swipeProps(key)}
                onDelete={() => onDeleteGroup(group, false)}
                editing={editingKey === key}
                onStartEditing={() => startEditing(key)}
                otherGroupNames={draft.groups
                  .filter((other) => other.id !== group.id)
                  .map((other) => other.name)}
                onCommitRename={(value) => commitRename(key, value)}
                menuItems={[
                  {
                    key: "item",
                    label: "項目にする",
                    icon: "item",
                    // D-190：指の端末では「…」を出さず、左スワイプのボタンに並べる（削除は右端、PreviewGroupSection）
                    swipe: {
                      label: "項目にする",
                      ariaLabel: `${group.name}を項目にする`,
                      tone: "brand",
                    },
                    onSelect: () =>
                      change(
                        (current) => dropGroup(current, group.id, "item"),
                        itemKey(group.id),
                      ),
                  },
                  {
                    key: "delete",
                    label: "削除",
                    icon: "trash",
                    danger: true,
                    onSelect: () => onDeleteGroup(group, true),
                  },
                ]}
              >
                {group.items.map((item) => renderItem(item, group))}
              </PreviewGroupSection>
            );
          })}
        </SortableContext>
        <UngroupedArea
          ids={draft.ungrouped.map((item) => item.id)}
          // グループがあるときだけ「未分類」と出す。空でも置き場所をいつも出す
          // （動かし始めてから出すと、ダイアログが伸びて真ん中に置き直され、行がずれて見えるため。利用者の報告）。
          // 動かしている間は、未分類にほかの項目がなければ出したままにする（境目で消えたり出たりすると、
          // ガタガタに見える。利用者の報告）。未分類のただ1つの項目を動かし始めたときも、その下に出す
          label={hasGroups}
          placeholder={
            hasGroups && draft.ungrouped.every((item) => item.id === activeId)
          }
          dragging={draggingItem !== null}
        >
          {draft.ungrouped.map((item) => renderItem(item, null))}
        </UngroupedArea>
      </div>
      {!draggingGroup && (
        // ダイアログの中に置く（ダイアログは最前面に出るので、外に置くと隠れる）
        <DragOverlay adjustScale={false}>
          {draggingItem && (
            <div
              aria-hidden="true"
              className="flex min-h-11 items-center gap-2 rounded-lg bg-background pl-3 shadow-md ring-1 ring-line pointer-coarse:pr-3"
            >
              {showSquares && (
                <span
                  className={`check-square ${keep && draggingItem.checked ? "check-square-on" : ""}`}
                />
              )}
              <span className="min-w-0 flex-1 py-2 wrap-break-word">
                {draggingItem.name}
              </span>
              {/* D-190：指の端末では元の行に「…」がないので出さない */}
              <span className="flex min-h-11 min-w-11 items-center justify-center text-xl text-muted pointer-coarse:hidden">
                …
              </span>
            </div>
          )}
        </DragOverlay>
      )}
    </DndContext>
  );
}

function PreviewGroupSection({
  group,
  label,
  disabled,
  menuOpen,
  onMenuOpenChange,
  menuItems,
  swipeOpen,
  onSwipeOpenChange,
  onDelete,
  editing,
  onStartEditing,
  otherGroupNames,
  onCommitRename,
  children,
}: {
  group: PasteGroup;
  label: string;
  disabled: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  menuItems: readonly RowMenuItem[];
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  // 中の項目ごと削除する（確認はダイアログが出す）
  onDelete: () => void;
  editing: boolean;
  onStartEditing: () => void;
  // プレビューのほかのグループの名前（同じ名前にはできない、V-14）
  otherGroupNames: readonly string[];
  onCommitRename: (value: string) => void;
  children: ReactNode;
}) {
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
    id: sectionId(group.id),
    data: { groupId: group.id },
    // 名前を変えている間・追加している間は動かさない
    disabled: disabled || editing,
    attributes: { role: "heading", roleDescription: "並べ替えできるグループ" },
  });

  return (
    // SC-07 と同じく、見出しを動かすと中の項目ごと動く
    <section
      ref={setNodeRef}
      aria-label={group.name}
      data-paste-key={groupKey(group.id)}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`mt-1 flex flex-col rounded-lg bg-background first:mt-0 ${isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      {/* D-168：SC-07 と同じく、見出しを左にスワイプすると赤い「削除」（中の項目ごと。確認してから消す、D-105）。
          D-190：指の端末では「…」を出さず、「…」の操作も同じスワイプに並べる。
          名前の入力中・メニューを開いている間・追加している間・ドラッグ中は横に引かない。
          見出しは、項目が別のグループへ移ってずれたときに滑らせる（useSlideOnRegroup。グループごと動かすと中の項目と二重になる） */}
      <div data-slide-key={`head-${group.id}`}>
        <SwipeDeleteRow
          open={swipeOpen}
          onOpenChange={onSwipeOpenChange}
          disabled={disabled || editing || menuOpen || active !== null}
          actions={[
            ...swipeActionsOf(menuItems),
            {
              key: "delete",
              label: "削除",
              ariaLabel: `${group.name}と中の項目を削除`,
              icon: "trash",
              tone: "danger",
              onSelect: onDelete,
            },
          ]}
          className="rounded-lg"
          contentClassName="rounded-lg bg-brand-soft"
        >
          <div
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            // ブラウザには縦のスクロールと拡大だけを任せる（横は左スワイプ、長押しの後は並べ替え）
            className="flex min-h-11 cursor-grab touch-pan-y touch-pinch-zoom items-center gap-2 rounded-lg pl-3 select-none pointer-coarse:pr-3 [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {editing ? (
              <span className="flex min-w-0 flex-1 flex-col py-1">
                <RenameField
                  label="グループ名"
                  name={group.name}
                  bold
                  validate={(value) =>
                    validateGroupName(value, otherGroupNames)
                  }
                  onCommit={onCommitRename}
                />
                <span className="text-xs text-muted">{label}</span>
              </span>
            ) : (
              <span className="flex min-w-0 flex-1 flex-col py-2">
                {/* SC-07 と同じく、名前を押すと入力欄になる。押したまま動かすと並べ替え（D-109） */}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onStartEditing}
                  className="cursor-grab text-left font-bold wrap-break-word"
                >
                  {group.name}
                  <span className="sr-only">（名前を変更）</span>
                </button>
                <span className="text-xs text-muted">{label}</span>
                {group.truncated && <TruncatedNote />}
              </span>
            )}
            <RowMenu
              label={`${group.name}の操作`}
              open={menuOpen}
              onOpenChange={onMenuOpenChange}
              disabled={disabled}
              hideOnTouch
              items={menuItems}
            />
          </div>
        </SwipeDeleteRow>
      </div>
      <SortableContext
        items={group.items.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="flex flex-col">{children}</ul>
      </SortableContext>
    </section>
  );
}

// 項目を動かしている間に並びが変わったら（別の区切りへ移った）、全部の行と区切りの位置を測り直す。
// dnd-kit が測り直すのは、項目が出入りした区切りの行と、大きさが変わった区切りだけ。間にあって位置だけがずれた
// グループは古い位置のまま判定される。動かし始めにも測る（未分類のただ1つの項目を動かし始めると、置き場所が出て
// 未分類の欄が伸びる。動かし始める前に測った大きさのままでは、伸びた所に置けない）
function MeasureOnRegroup({
  draft,
  dragging,
}: {
  draft: PasteDraft;
  dragging: boolean;
}) {
  const { measureDroppableContainers } = useDndContext();
  useEffect(() => {
    if (!dragging) return;
    // 番号を渡さずに呼ぶと、同じときに dnd-kit が出す「この行だけ測る」と合わさって、その行だけになる
    measureDroppableContainers([
      sectionId(null),
      ...draft.groups.map((group) => sectionId(group.id)),
      ...allItems(draft).map((item) => item.id),
    ]);
  }, [draft, dragging, measureDroppableContainers]);
  return null;
}

// グループに入れない項目。SC-07 の未分類と同じく、いちばん下に置く。空でも項目の置き場所になる
function UngroupedArea({
  ids,
  label,
  placeholder,
  dragging,
  children,
}: {
  ids: number[];
  label: boolean;
  placeholder: boolean;
  dragging: boolean;
  children: ReactNode;
}) {
  // isOver になるのは、項目のない未分類の上へ項目を動かしているときだけ（detectPreviewSortTarget）
  const { setNodeRef, isOver } = useDroppable({
    id: sectionId(null),
    data: { groupId: null },
  });
  const dropHint = placeholder && dragging;
  return (
    <section
      ref={setNodeRef}
      aria-label="未分類の項目"
      // 一覧の残りの高さまで広げ、置き場所の枠より下の空いた所で離しても未分類に入るようにする
      className="flex grow flex-col pt-1"
    >
      {label && (
        <p
          data-slide-key="ungrouped-label"
          className="px-3 pt-2 pb-1 text-xs text-muted"
          aria-hidden="true"
        >
          未分類
        </p>
      )}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col">{children}</ul>
      </SortableContext>
      {placeholder && (
        // 項目の行（44px＋下の線1px）と同じ高さにし、項目と入れ替わっても一覧の高さを変えない。
        // 動かしている間は緑の点線にし、ここへ置ける所まで動かしたら薄い緑で塗る（離すとここへ入る）。文と大きさは変えない
        <p
          data-slide-key="ungrouped-placeholder"
          data-drop-ready={isOver || undefined}
          className={`mx-1 flex min-h-11.25 items-center rounded-lg border-2 border-dashed px-3 text-sm ${isOver ? "border-brand bg-brand-soft/70 text-foreground" : dropHint ? "border-brand/60 text-muted" : "border-line text-faint"}`}
        >
          ここに置くと未分類になります
        </p>
      )}
    </section>
  );
}

function PreviewItemRow({
  item,
  groupId,
  showSquare,
  keep,
  disabled,
  combineTarget,
  menuOpen,
  onMenuOpenChange,
  menuItems,
  swipeOpen,
  onSwipeOpenChange,
  onDelete,
  editing,
  onStartEditing,
  onCommitRename,
}: {
  item: PasteItem;
  // 入っているグループ（未分類は null）。どのグループの中で並べ替えるかの判定に使う（SC-07 と同じ）
  groupId: number | null;
  showSquare: boolean;
  keep: boolean;
  disabled: boolean;
  combineTarget: boolean;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  menuItems: readonly RowMenuItem[];
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onDelete: () => void;
  editing: boolean;
  onStartEditing: () => void;
  onCommitRename: (value: string) => void;
}) {
  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    over,
  } = useSortable({
    id: item.id,
    data: { groupId },
    disabled: disabled || editing,
    attributes: { role: "listitem", roleDescription: "並べ替えできる項目" },
    // 動かしている間に別のグループへ入ってずれた行は useSlideOnRegroup が滑らせるので、dnd-kit では滑らせない
    animateLayoutChanges: animateLayoutChangesAfterDrop,
  });
  // 行そのものを持ち手にする。キーボードは行にカーソルがあるときだけ持ち上げ、中のボタン・入力欄では持ち上げない
  const setRowRef = useCallback(
    (node: HTMLLIElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );

  return (
    <li
      ref={setRowRef}
      {...attributes}
      {...listeners}
      data-paste-key={itemKey(item.id)}
      data-slide-key={itemKey(item.id)}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる
      className={`relative flex cursor-grab touch-pan-y touch-pinch-zoom flex-col border-b border-line-soft bg-background select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${combineTarget ? "z-10" : ""}`}
    >
      {combineTarget && <CombineTargetFrame />}
      {/* 動かしている行の元の場所は、緑の点線の枠で収まる場所を示す（SC-07 と同じ）。
          置き場所の枠の上にあるときは、離すと枠へ入るので、元の場所の印は出さない */}
      {isDragging && over?.id !== sectionId(null) && <DragInsertionMark />}
      {/* D-168：SC-07 と同じく、左にスワイプすると赤い「削除」。名前の入力中・メニューを開いている間・ドラッグ中は横に引かない。
          D-190：指の端末では「…」を出さず、「…」の操作も同じスワイプに並べる */}
      <SwipeDeleteRow
        open={swipeOpen}
        onOpenChange={onSwipeOpenChange}
        disabled={disabled || editing || menuOpen || active !== null}
        actions={[
          ...swipeActionsOf(menuItems),
          {
            key: "delete",
            label: "削除",
            ariaLabel: `${item.name}を削除`,
            icon: "trash",
            tone: "danger",
            onSelect: onDelete,
          },
        ]}
        contentClassName="bg-background"
      >
        <div
          className={`flex min-h-11 items-center gap-2 pointer-coarse:pr-3 ${groupId !== null ? "pl-7" : "pl-3"} ${isDragging ? "opacity-0" : ""}`}
        >
          {showSquare && (
            <span
              aria-hidden="true"
              className={`check-square ${keep && item.checked ? "check-square-on" : ""}`}
            />
          )}
          {editing ? (
            <span className="flex min-w-0 flex-1 flex-col py-1">
              <RenameField
                label="項目名"
                name={item.name}
                onCommit={onCommitRename}
              />
            </span>
          ) : (
            <span className="flex min-w-0 flex-1 flex-col py-2">
              {/* SC-07 と同じく、名前を押すと入力欄になる。押したまま動かすと並べ替え（SC-07-8） */}
              <button
                type="button"
                disabled={disabled}
                onClick={onStartEditing}
                className="cursor-grab text-left wrap-break-word"
              >
                {item.name}
                {keep && item.checked && (
                  <span className="sr-only">（チェック済み）</span>
                )}
                <span className="sr-only">（名前を変更）</span>
              </button>
              {item.truncated && <TruncatedNote />}
            </span>
          )}
          <RowMenu
            label={`${item.name}の操作`}
            open={menuOpen}
            onOpenChange={onMenuOpenChange}
            disabled={disabled}
            hideOnTouch
            items={menuItems}
          />
        </div>
      </SwipeDeleteRow>
    </li>
  );
}

// 名前の入力欄。Enter・欄外で確定し、Esc はダイアログが取りやめにする（PasteItemsDialog）。
// validate があれば確定の前に確かめ、だめなら欄のすぐ下にエラーを出して入力を続ける（SC-07 のグループ名と同じ）
function RenameField({
  label,
  name,
  bold = false,
  validate,
  onCommit,
}: {
  label: string;
  name: string;
  bold?: boolean;
  validate?: (value: string) => string | undefined;
  onCommit: (value: string) => void;
}) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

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
          if (event.nativeEvent.isComposing) return;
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
        className={`field min-h-9 min-w-0 px-2 py-[4.5px] ${bold ? "font-bold" : ""}`}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function TruncatedNote() {
  return (
    <span className="text-xs text-muted">
      {ITEM_NAME_MAX_LENGTH}文字までにしました
    </span>
  );
}
