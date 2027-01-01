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
  type ComponentProps,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { validateGroupName } from "@/features/grouping/validation";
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
import { UNGROUPED_NAME } from "./pasteText";
import {
  allItems,
  dropGroup,
  groupOfItem,
  makeGroup,
  moveGroup,
  moveItem,
  removeItem,
  reorderItem,
  type PreviewDraft,
  type PreviewGroup,
  type PreviewItem,
} from "./previewDraft";
import {
  SwipeDeleteRow,
  swipeActionsOf,
  useSwipeOpenRow,
} from "./SwipeDeleteRow";
import {
  animateLayoutChangesAfterDrop,
  useSlideOnRegroup,
} from "./useSlideOnRegroup";

// 持ち上げた行をスクロールする枠の中に留め、端に近づけたら枠の中をスクロールする（ダイアログの外へ出さない）
const DRAG_MODIFIERS = [restrictToVerticalAxis, restrictToScrollArea];

// 「…」を開いている行・名前を変えている行の印。項目とグループの番号は重ならないが、種類も付けて見分ける
export function itemKey(id: number): string {
  return `i${id}`;
}

export function groupKey(id: number): string {
  return `g${id}`;
}

type Change<Draft> = (update: (current: Draft) => Draft) => void;

/** 行・見出しの中身を描く側（画面ごとに違う）に渡すもの */
export type PreviewRow = {
  // 名前を直しているか
  editing: boolean;
  // 名前を直し始める。スマホでキーボードを出すため、押した操作の中で欄まで描く（flushSync）ので、
  // 欄は描かれた直後（useLayoutEffect）に自分でカーソルを置く
  startEditing: () => void;
  // 右端の「…」（RowMenu）にそのまま渡す。指の端末では出さず、同じ操作を左スワイプに並べる（D-190）
  menu: ComponentProps<typeof RowMenu>;
};

/** 画面ごとに違う、並びの見た目。動かす・スワイプする・メニューを開く動きは変えない */
export type PreviewLook = {
  // 一覧の枠
  list: string;
  // グループ1つ分（見出しと中の項目）
  group: string;
  // 見出しの帯の外側と、帯の中の並び
  head: string;
  headRow: string;
  // グループの中の項目の並びと、未分類の項目の置き場所
  groupItems: string;
  ungrouped: string;
};

type Props<Item extends PreviewItem, Group extends PreviewGroup<Item>> = {
  draft: PreviewDraft<Item, Group>;
  // 「…」・左スワイプの操作で構成を変える。今の構成から作り直す形で渡す
  onChange: Change<PreviewDraft<Item, Group>>;
  // 長押しで並べ替える・別のグループへ移す。動かしている途中も続けて呼ぶ
  onSort: Change<PreviewDraft<Item, Group>>;
  // 登録している間は動かせず、操作も押せない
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
  onDeleteGroup: (group: Group, fromMenu: boolean) => void;
  // 「グループにする」で項目から作る空のグループと、「項目にする」で見出しから作る項目
  toGroup: (item: Item) => Group;
  toItem: (group: Group) => Item;
  look: PreviewLook;
  renderItem: (item: Item, row: PreviewRow, group: Group | null) => ReactNode;
  renderGroup: (group: Group, row: PreviewRow) => ReactNode;
  // 指やマウスで動かしている間に浮かせる行
  renderDragged: (item: Item) => ReactNode;
  // グループの中の項目の下・未分類の項目の上と下に置くもの。未分類の側は、行がずれるのと一緒に滑らせるので data-slide-key を付ける
  renderGroupFoot?: (group: Group) => ReactNode;
  ungroupedHead?: ReactNode;
  ungroupedFoot?: ReactNode;
};

/**
 * 登録する前に直す一覧。まとめて追加のプレビュー（SC-07-26、D-165）と、写真の読み取りの確認画面（SC-22-7）で共有し、
 * 行と見出しの中身・見た目（look）だけを使う側が決める。SC-07 と同じく、グループが上・未分類が下。
 * SC-07 と同じように、行を長押し（パソコンは押したまま動かす）で並べ替え・別のグループへ移し、見出しを動かすとグループごと動く。
 * D-168（利用者の指示）：SC-07 と同じ操作感にする。行の「…」は SC-07 と同じメニュー（components/RowMenu）、
 * スマホの左スワイプで削除（SwipeDeleteRow）も SC-07 と共通の部品を使う。動かしている行の元の場所は、SC-07 と同じく空のすき間だけにする（D-216）
 */
export function PreviewList<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>({
  draft,
  onChange,
  onSort,
  disabled,
  openKey,
  onOpenKeyChange,
  editingKey,
  onEditingKeyChange,
  onDraggingChange,
  onError,
  onDeleteGroup,
  toGroup,
  toItem,
  look,
  renderItem,
  renderGroup,
  renderDragged,
  renderGroupFoot,
  ungroupedHead,
  ungroupedFoot,
}: Props<Item, Group>) {
  type Draft = PreviewDraft<Item, Group>;
  const dndId = useId();
  const sensors = useItemSortSensors();
  const listRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  // 動かし始めたときの構成。外へ離した・Esc でやめたときに戻す
  const beforeDrag = useRef<Draft | null>(null);
  // D-105：左スワイプで「削除」を出している行（1行だけ）
  const { swipeProps } = useSwipeOpenRow();
  // 動かしている行が別のグループ（未分類も）へ入ったとき、ずれた行・見出しなどを跳ばさずに滑らせる
  // （境目でガタガタに見えた、利用者の報告）。対象は data-slide-key を付けた要素
  const slideNextChange = useSlideOnRegroup(listRef, activeId !== null, draft);
  // 操作で未分類の下などへ移した行を、描いた後に見える所まで動かす（同じ行でももう一度動かせるよう、毎回新しい値にする）
  const [reveal, setReveal] = useState<{ key: string } | null>(null);

  useEffect(() => {
    if (reveal === null) return;
    listRef.current
      ?.querySelector(`[data-preview-key="${reveal.key}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [reveal]);

  const items = allItems(draft);
  const draggingItem =
    typeof activeId === "number"
      ? (items.find((item) => item.id === activeId) ?? null)
      : null;
  const draggingGroup = activeId !== null && isSectionId(activeId);

  function handleDragStart({ active }: DragStartEvent) {
    beforeDrag.current = draft;
    onOpenKeyChange(null);
    onDraggingChange(true);
    setActiveId(active.id);
  }

  // 別のグループ（未分類も）へ入った時点で、その中へ移す。同じグループの中は、周りの行をずらして見せる。
  // D-217：項目のない未分類も、入った時点で移す（SC-07 と同じ）。置き場所の文は消え、その場所が行のすき間になる
  function handleDragOver({ active, over }: DragOverEvent) {
    if (isSectionId(active.id) || !over || over.id === active.id) return;
    const itemId = Number(active.id);
    const dragged = active.rect.current.translated;
    onSort((current) => {
      const from = groupOfItem(current, itemId);
      const to = isSectionId(over.id)
        ? groupIdOfSection(over.id)
        : groupOfItem(current, Number(over.id));
      if (from === undefined || to === undefined || from === to) return current;
      const target: readonly Item[] =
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
    beforeDrag.current = null;
    onDraggingChange(false);
    setActiveId(null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    const original = beforeDrag.current;
    clearDragState();
    // 一覧の外で離したときは、動かす前に戻す
    if (!over) {
      if (original) onSort(() => original);
      return;
    }
    if (isSectionId(active.id)) {
      const from = groupIdOfSection(active.id);
      const to = isSectionId(over.id) ? groupIdOfSection(over.id) : null;
      if (from !== null && to !== null && from !== to) {
        onSort((current) => moveGroup(current, from, to));
      }
      return;
    }
    // 入った時点の移しより先に、項目のない未分類の上で離した。ここで未分類へ移し、上へ詰まる「未分類」の字などは滑らせる
    if (over.id === sectionId(null)) {
      const itemId = Number(active.id);
      slideNextChange(itemKey(itemId));
      onSort((current) =>
        moveItem(current, itemId, null, current.ungrouped.length),
      );
      return;
    }
    if (!isSectionId(over.id) && over.id !== active.id) {
      onSort((current) =>
        reorderItem(current, Number(active.id), Number(over.id)),
      );
    }
  }

  function handleDragCancel() {
    const original = beforeDrag.current;
    clearDragState();
    if (original) onSort(() => original);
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

  // 行・見出しの中身を描く側に渡すもの。「…」のメニューを開いている行は1行だけで、
  // 閉じるのは RowMenu（外を押す・Esc・選んだとき）
  function rowOf(
    key: string,
    name: string,
    menuItems: readonly RowMenuItem[],
  ): PreviewRow {
    return {
      editing: editingKey === key,
      startEditing: () =>
        flushSync(() => {
          onOpenKeyChange(null);
          onEditingKeyChange(key);
        }),
      menu: {
        label: `${name}の操作`,
        open: openKey === key,
        onOpenChange: (open) => onOpenKeyChange(open ? key : null),
        disabled,
        hideOnTouch: true,
        items: menuItems,
      },
    };
  }

  // D-165（利用者の指示）：移す操作（グループから外す・別のグループへ入れる）は長押しで動かすだけにし、
  // 「…」には長押しではできない操作だけを置く。D-168（利用者の指示）：SC-07 と同じアイコン付きのメニューで、
  // 「外す」は「削除」にする（SC-07-10 と同じく赤い字とごみ箱）
  function renderItemRow(item: Item, group: Group | null) {
    const key = itemKey(item.id);
    const remove = () => onChange((current) => removeItem(current, item.id));
    const row = rowOf(key, item.name, [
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
                onChange((current) => makeGroup(current, item.id, toGroup));
                setReveal({ key: groupKey(item.id) });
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
    ]);
    return (
      <PreviewItemRow
        key={item.id}
        item={item}
        groupId={group?.id ?? null}
        disabled={disabled}
        row={row}
        {...swipeProps(key)}
        onDelete={remove}
      >
        {renderItem(item, row, group)}
      </PreviewItemRow>
    );
  }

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
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <MeasureOnRegroup draft={draft} dragging={draggingItem !== null} />
      <div
        ref={listRef}
        // Chrome の scroll anchoring は切る（overflow-anchor。中身が動く枠の側でも切る）：一覧がスクロールしているときに
        // 項目を別のグループへ移すと、見えている行を保とうとして1行分スクロールし直し、指の下が元のグループに戻って移し直す、を
        // 止まらずに繰り返した（画面が描き直しの上限を超えて止まり、共通のエラー画面が出た。利用者の報告）。
        // relative は、滑らせる行の位置を測る基準にするため（useSlideOnRegroup）
        className={`relative flex flex-col [overflow-anchor:none] ${look.list}`}
      >
        <SortableContext
          items={draft.groups.map((group) => sectionId(group.id))}
          strategy={verticalListSortingStrategy}
        >
          {draft.groups.map((group) => {
            const key = groupKey(group.id);
            const row = rowOf(key, group.name, [
              {
                key: "item",
                label: "項目にする",
                icon: "item",
                // D-190：指の端末では「…」を出さず、左スワイプのボタンに並べる（削除は右端、PreviewGroupSection）
                swipe: {
                  label: "項目",
                  ariaLabel: `${group.name}を項目にする`,
                  tone: "brand",
                },
                onSelect: () => {
                  onChange((current) => dropGroup(current, group.id, toItem));
                  setReveal({ key: itemKey(group.id) });
                },
              },
              {
                key: "delete",
                label: "削除",
                icon: "trash",
                danger: true,
                onSelect: () => onDeleteGroup(group, true),
              },
            ]);
            return (
              <PreviewGroupSection
                key={group.id}
                group={group}
                look={look}
                disabled={disabled}
                row={row}
                {...swipeProps(key)}
                onDelete={() => onDeleteGroup(group, false)}
                head={renderGroup(group, row)}
                foot={renderGroupFoot?.(group)}
              >
                {group.items.map((item) => renderItemRow(item, group))}
              </PreviewGroupSection>
            );
          })}
        </SortableContext>
        <UngroupedArea
          ids={draft.ungrouped.map((item) => item.id)}
          className={look.ungrouped}
          head={ungroupedHead}
          foot={ungroupedFoot}
        >
          {draft.ungrouped.map((item) => renderItemRow(item, null))}
        </UngroupedArea>
      </div>
      {!draggingGroup && (
        // ダイアログの中に置く（ダイアログは最前面に出るので、外に置くと隠れる）
        <DragOverlay adjustScale={false}>
          {draggingItem && (
            <div
              aria-hidden="true"
              className="rounded-lg bg-background shadow-md ring-1 ring-line"
            >
              {renderDragged(draggingItem)}
            </div>
          )}
        </DragOverlay>
      )}
    </DndContext>
  );
}

function PreviewGroupSection<Item extends PreviewItem>({
  group,
  look,
  disabled,
  row,
  swipeOpen,
  onSwipeOpenChange,
  onDelete,
  head,
  foot,
  children,
}: {
  group: PreviewGroup<Item>;
  look: PreviewLook;
  disabled: boolean;
  row: PreviewRow;
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  // 中の項目ごと削除する（確認はダイアログが出す）
  onDelete: () => void;
  head: ReactNode;
  foot: ReactNode;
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
    // 名前を変えている間・登録している間は動かさない
    disabled: disabled || row.editing,
    attributes: { role: "heading", roleDescription: "並べ替えできるグループ" },
  });

  return (
    // SC-07 と同じく、見出しを動かすと中の項目ごと動く
    <section
      ref={setNodeRef}
      aria-label={group.name}
      data-preview-key={groupKey(group.id)}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex flex-col rounded-lg bg-background ${look.group} ${isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      {/* D-168：SC-07 と同じく、見出しを左にスワイプすると赤い「削除」（中の項目ごと。確認してから消す、D-105）。
          D-190：指の端末では「…」を出さず、「…」の操作も同じスワイプに並べる。
          名前の入力中・メニューを開いている間・登録している間・ドラッグ中は横に引かない。
          見出しは、項目が別のグループへ移ってずれたときに滑らせる（useSlideOnRegroup。グループごと動かすと中の項目と二重になる） */}
      <div data-slide-key={`head-${group.id}`}>
        <SwipeDeleteRow
          open={swipeOpen}
          onOpenChange={onSwipeOpenChange}
          disabled={disabled || row.editing || row.menu.open || active !== null}
          actions={[
            ...swipeActionsOf(row.menu.items),
            {
              key: "delete",
              label: "削除",
              ariaLabel: `${group.name}と中の項目を削除`,
              icon: "trash",
              tone: "danger",
              onSelect: onDelete,
            },
          ]}
          className={`rounded-lg ${look.head}`}
          contentClassName="rounded-lg bg-brand-soft"
        >
          <div
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            // ブラウザには縦のスクロールと拡大だけを任せる（横は左スワイプ、長押しの後は並べ替え）
            className={`flex min-h-11 cursor-grab touch-pan-y touch-pinch-zoom items-center gap-2 rounded-lg select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${look.headRow}`}
          >
            {head}
          </div>
        </SwipeDeleteRow>
      </div>
      <SortableContext
        items={group.items.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className={`flex flex-col ${look.groupItems}`}>{children}</ul>
      </SortableContext>
      {foot}
    </section>
  );
}

// 項目を動かしている間に並びが変わったら（別の区切りへ移った）、全部の行と区切りの位置を測り直す。
// dnd-kit が測り直すのは、項目が出入りした区切りの行と、大きさが変わった区切りだけ。間にあって位置だけがずれた
// グループは古い位置のまま判定される。動かし始めにも測る。
function MeasureOnRegroup<
  Item extends PreviewItem,
  Group extends PreviewGroup<Item>,
>({
  draft,
  dragging,
}: {
  draft: PreviewDraft<Item, Group>;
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
  className,
  head,
  foot,
  children,
}: {
  ids: number[];
  className: string;
  head: ReactNode;
  foot: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({
    id: sectionId(null),
    data: { groupId: null },
  });
  return (
    <section
      ref={setNodeRef}
      aria-label="未分類の項目"
      // 一覧の残りの高さまで広げ、いちばん下の空いた所へ動かしても未分類に入るようにする
      className={`flex grow flex-col ${className}`}
    >
      {head}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col">{children}</ul>
      </SortableContext>
      {foot}
    </section>
  );
}

function PreviewItemRow({
  item,
  groupId,
  disabled,
  row,
  swipeOpen,
  onSwipeOpenChange,
  onDelete,
  children,
}: {
  item: PreviewItem;
  // 入っているグループ（未分類は null）。どのグループの中で並べ替えるかの判定に使う（SC-07 と同じ）
  groupId: number | null;
  disabled: boolean;
  row: PreviewRow;
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onDelete: () => void;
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
    id: item.id,
    data: { groupId },
    disabled: disabled || row.editing,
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
      data-preview-key={itemKey(item.id)}
      data-slide-key={itemKey(item.id)}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる
      className={`relative flex cursor-grab touch-pan-y touch-pinch-zoom flex-col border-b border-line-soft bg-background select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isDragging ? "opacity-0" : ""}`}
    >
      {/* D-168：SC-07 と同じく、左にスワイプすると赤い「削除」。名前の入力中・メニューを開いている間・ドラッグ中は横に引かない。
          D-190：指の端末では「…」を出さず、「…」の操作も同じスワイプに並べる */}
      <SwipeDeleteRow
        open={swipeOpen}
        onOpenChange={onSwipeOpenChange}
        disabled={disabled || row.editing || row.menu.open || active !== null}
        actions={[
          ...swipeActionsOf(row.menu.items),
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
        {children}
      </SwipeDeleteRow>
    </li>
  );
}
