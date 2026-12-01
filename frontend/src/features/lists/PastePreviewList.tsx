"use client";

import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  useDndContext,
  useDroppable,
  type Announcements,
  type DragEndEvent,
  type DragMoveEvent,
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
import { trimLikeLaravel } from "@/features/auth/validation";
import { validateGroupName } from "@/features/grouping/validation";
import {
  combineTargetOf,
  detectSortTarget,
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
import { ITEM_NAME_MAX_LENGTH } from "./validation";

// D-152：項目をグループなしの項目の真ん中に重ねてから、グループにする相手にするまで待つ長さ（SC-07 と同じ）
const COMBINE_DWELL_MS = 500;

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
};

/**
 * SC-07-26・D-165（利用者が案から選んだ）：まとめて追加のプレビュー。SC-07 と同じく、グループが上・グループなしが下。
 * SC-07 と同じように、行を長押し（パソコンは押したまま動かす）で並べ替え・別のグループへ移し、見出しを動かすとグループごと動く。
 * グループなしの項目の真ん中に重ねて0.5秒待つと、重ねられた項目の名前のグループになる（D-111・D-152）。
 * 「…」の操作（D-161・D-164）も残す（パソコンのキーボード・名前を変えるため）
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
}: Props) {
  const dndId = useId();
  const sensors = useItemSortSensors();
  const listRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  // 動かし始めたときの構成。外へ離した・Esc でやめたときに戻す
  const beforeDrag = useRef<PasteDraft | null>(null);
  // D-111・D-152：重ねている相手（0.5秒待った後）と、待っている間の相手
  const [combineTargetId, setCombineTargetId] = useState<number | null>(null);
  const combineTargetRef = useRef<number | null>(null);
  const combineDwell = useRef<{ id: number; timer: number } | null>(null);
  // 操作でグループなしの下などへ移した行を、描いた後に見える所まで動かす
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

  // 別のグループ（グループなしも）へ入った時点で、その中へ移す。同じグループの中は、周りの行をずらして見せる
  function handleDragOver({ active, over }: DragOverEvent) {
    if (isSectionId(active.id) || !over || over.id === active.id) return;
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

  function setCombineTarget(id: number | null) {
    combineTargetRef.current = id;
    setCombineTargetId(id);
  }

  function cancelCombineDwell() {
    if (combineDwell.current) window.clearTimeout(combineDwell.current.timer);
    combineDwell.current = null;
  }

  // D-152：行の真ん中に重ねてから0.5秒たつまでは相手にしない（SC-07 の handleDragMove と同じ）
  function handleDragMove({ collisions }: DragMoveEvent) {
    const hovered = combineTargetOf(collisions);
    if (
      hovered !== null &&
      (hovered === combineTargetRef.current ||
        hovered === combineDwell.current?.id)
    )
      return;
    cancelCombineDwell();
    if (combineTargetRef.current !== null) setCombineTarget(null);
    if (hovered === null) return;
    combineDwell.current = {
      id: hovered,
      timer: window.setTimeout(() => {
        combineDwell.current = null;
        setCombineTarget(hovered);
      }, COMBINE_DWELL_MS),
    };
  }

  function clearDragState() {
    cancelCombineDwell();
    setCombineTarget(null);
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
        ? "「グループなし」"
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

  // 行の「…」の操作を押したら、操作の並びを閉じてから変える
  function act(update: (current: PasteDraft) => PasteDraft, reveal?: string) {
    onOpenKeyChange(null);
    change(update, reveal);
  }

  // D-165（利用者の指示）：移す操作（グループから外す・別のグループへ入れる）は長押しで動かすだけにし、
  // 「…」には長押しではできない操作（グループにする・項目にする・外す）だけを置く
  function renderItem(item: PasteItem, group: PasteGroup | null) {
    const key = itemKey(item.id);
    return (
      <PreviewItemRow
        key={item.id}
        item={item}
        groupId={group?.id ?? null}
        showSquare={showSquares}
        keep={keep}
        disabled={disabled}
        combineTarget={combineTargetId === item.id}
        menuOpen={openKey === key}
        onToggleMenu={() => onOpenKeyChange(openKey === key ? null : key)}
        editing={editingKey === key}
        onStartEditing={() => startEditing(key)}
        onCommitRename={(value) => commitRename(key, value)}
      >
        {item.name !== UNGROUPED_NAME && (
          <MenuChip
            disabled={disabled}
            onClick={() =>
              act((current) => makeGroup(current, item.id), groupKey(item.id))
            }
          >
            グループにする
          </MenuChip>
        )}
        <MenuChip
          disabled={disabled}
          danger
          onClick={() => act((current) => removeItem(current, item.id))}
        >
          外す
        </MenuChip>
      </PreviewItemRow>
    );
  }

  const hasGroups = draft.groups.length > 0;

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={detectSortTarget}
      // グループなしの欄の大きさが動かしている間に変わるので、移動先として測り直す（SC-07 と同じ）
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      modifiers={DRAG_MODIFIERS}
      accessibility={{ announcements, screenReaderInstructions }}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        ref={listRef}
        // 行を押したら（「…」と操作のボタンは除く）、開いている操作の並びを先に閉じる。開いたまま長押しすると、
        // 並びの分だけ背の高い行として持ち上げてから縮み、重ねる位置の判定が下にずれるため
        onPointerDownCapture={(event) => {
          if (openKey === null) return;
          if (
            event.target instanceof Element &&
            event.target.closest("[data-row-action]")
          )
            return;
          onOpenKeyChange(null);
        }}
        className="flex max-h-[45dvh] flex-col overflow-y-auto overscroll-contain rounded-xl border border-line p-1"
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
                menuOpen={openKey === key}
                onToggleMenu={() =>
                  onOpenKeyChange(openKey === key ? null : key)
                }
                editing={editingKey === key}
                onStartEditing={() => startEditing(key)}
                otherGroupNames={draft.groups
                  .filter((other) => other.id !== group.id)
                  .map((other) => other.name)}
                onCommitRename={(value) => commitRename(key, value)}
                menu={
                  <>
                    <MenuChip
                      disabled={disabled}
                      onClick={() =>
                        act(
                          (current) => dropGroup(current, group.id, "item"),
                          itemKey(group.id),
                        )
                      }
                    >
                      項目にする
                    </MenuChip>
                    <MenuChip
                      disabled={disabled}
                      danger
                      onClick={() =>
                        act((current) =>
                          dropGroup(current, group.id, "removeAll"),
                        )
                      }
                    >
                      {group.items.length > 0
                        ? `項目ごと外す（${group.items.length}件）`
                        : "外す"}
                    </MenuChip>
                  </>
                }
              >
                {group.items.map((item) => renderItem(item, group))}
              </PreviewGroupSection>
            );
          })}
        </SortableContext>
        <UngroupedArea
          ids={draft.ungrouped.map((item) => item.id)}
          // グループがあるときだけ「グループなし」と出す。空でも置き場所をいつも出す
          // （動かし始めてから出すと、ダイアログが伸びて真ん中に置き直され、行がずれて見えるため。利用者の報告）
          label={hasGroups}
          placeholder={hasGroups && draft.ungrouped.length === 0}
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
              className="flex min-h-11 items-center gap-2 rounded-lg bg-background pl-3 shadow-md ring-1 ring-line"
            >
              {showSquares && (
                <span
                  className={`check-square ${keep && draggingItem.checked ? "check-square-on" : ""}`}
                />
              )}
              <span className="min-w-0 flex-1 py-2 wrap-break-word">
                {draggingItem.name}
              </span>
              <span className="flex min-h-11 min-w-11 items-center justify-center text-xl text-muted">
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
  onToggleMenu,
  editing,
  onStartEditing,
  otherGroupNames,
  onCommitRename,
  menu,
  children,
}: {
  group: PasteGroup;
  label: string;
  disabled: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  editing: boolean;
  onStartEditing: () => void;
  // プレビューのほかのグループの名前（同じ名前にはできない、V-14）
  otherGroupNames: readonly string[];
  onCommitRename: (value: string) => void;
  menu: ReactNode;
  children: ReactNode;
}) {
  const {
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
      <div
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        // ブラウザには縦のスクロールと拡大だけを任せる（長押しの後は並べ替え）
        className="flex min-h-11 cursor-grab touch-pan-y touch-pinch-zoom items-center gap-2 rounded-lg bg-brand-soft pl-3 select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {editing ? (
          <span className="flex min-w-0 flex-1 flex-col py-1">
            <RenameField
              label="グループ名"
              name={group.name}
              bold
              validate={(value) => validateGroupName(value, otherGroupNames)}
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
        <MenuButton
          name={group.name}
          open={menuOpen}
          disabled={disabled}
          onClick={onToggleMenu}
        />
      </div>
      {/* 一覧の中で動かすので、重ねるメニューではなく行のすぐ下に出す（ダイアログの端で切れないように） */}
      {menuOpen && <div className="flex flex-wrap gap-2 py-2 pl-3">{menu}</div>}
      <SortableContext
        items={group.items.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="flex flex-col">{children}</ul>
      </SortableContext>
    </section>
  );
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
  const { setNodeRef } = useDroppable({
    id: sectionId(null),
    data: { groupId: null },
  });
  const { measureDroppableContainers } = useDndContext();
  // 動かしている間に最後の項目を別のグループへ移すと、置き場所が出る。出たらこの欄の大きさを測り直す
  // （dnd-kit は動かし始めたときに測った大きさで判定するので、測り直さないと置けない）
  const dropHint = placeholder && dragging;
  useEffect(() => {
    if (dropHint) measureDroppableContainers([sectionId(null)]);
  }, [dropHint, measureDroppableContainers]);
  return (
    <section
      ref={setNodeRef}
      aria-label="グループなしの項目"
      className="flex flex-col pt-1"
    >
      {label && (
        <p className="px-3 pt-2 pb-1 text-xs text-muted" aria-hidden="true">
          グループなし
        </p>
      )}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col">{children}</ul>
      </SortableContext>
      {placeholder && (
        // 項目の行（44px＋下の線1px）と同じ高さにし、項目と入れ替わっても一覧の高さを変えない。
        // 動かしている間は緑の点線にするだけで、文と大きさは変えない
        <p
          className={`mx-1 flex min-h-11.25 items-center rounded-lg border-2 border-dashed px-3 text-sm ${dropHint ? "border-brand/60 text-muted" : "border-line text-faint"}`}
        >
          ここに置くとグループに入れません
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
  onToggleMenu,
  editing,
  onStartEditing,
  onCommitRename,
  children,
}: {
  item: PasteItem;
  // 入っているグループ（グループなしは null）。どのグループの中で並べ替えるかの判定に使う（SC-07 と同じ）
  groupId: number | null;
  showSquare: boolean;
  keep: boolean;
  disabled: boolean;
  combineTarget: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  editing: boolean;
  onStartEditing: () => void;
  onCommitRename: (value: string) => void;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.id,
    data: { groupId },
    disabled: disabled || editing,
    attributes: { role: "listitem", roleDescription: "並べ替えできる項目" },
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
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative flex cursor-grab touch-pan-y touch-pinch-zoom flex-col border-b border-line-soft bg-background select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${combineTarget ? "z-10" : ""}`}
    >
      {combineTarget && (
        // D-111：すき間の点線と見分けられるよう、重ねられた行は実線の緑の枠で囲む（SC-07 と同じ）
        <div
          aria-hidden="true"
          data-combine-target
          className="pointer-events-none absolute -inset-1 z-10 rounded-xl border-2 border-brand bg-brand-soft/40"
        />
      )}
      {isDragging && (
        // 動かしている行の元の場所は、緑の点線の枠で収まる場所を示す（SC-07 と同じ）
        <div
          aria-hidden="true"
          data-drag-insertion
          className="pointer-events-none absolute inset-x-0 inset-y-1 z-10 rounded-lg border-2 border-dashed border-brand/60 bg-brand-soft/70"
        />
      )}
      <div
        className={`flex min-h-11 items-center gap-2 ${groupId !== null ? "pl-7" : "pl-3"} ${isDragging ? "opacity-0" : ""}`}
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
        <MenuButton
          name={item.name}
          open={menuOpen}
          disabled={disabled}
          onClick={onToggleMenu}
        />
      </div>
      {menuOpen && !isDragging && (
        <div className="flex flex-wrap gap-2 py-2 pl-3">{children}</div>
      )}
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

function MenuButton({
  name,
  open,
  disabled,
  onClick,
}: {
  name: string;
  open: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-row-action
      aria-label={`${name}の操作`}
      aria-expanded={open}
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted press hover:bg-sunken"
    >
      …
    </button>
  );
}

// 行の「…」で出す操作のボタン。押せる範囲は44px（tap-target）。外す操作は赤い文字。追加している間は押せない
function MenuChip({
  danger = false,
  disabled = false,
  onClick,
  children,
}: {
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-row-action
      onClick={onClick}
      disabled={disabled}
      className={`tap-target rounded-full border border-line px-3 py-1 text-sm press disabled:opacity-50 ${danger ? "text-danger" : ""}`}
    >
      {children}
    </button>
  );
}
