"use client";

import type {
  Announcements,
  Collision,
  CollisionDetection,
  Modifier,
  ScreenReaderInstructions,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { closestCenter } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useDragSensors } from "@/components/dragSensors";
import type { PackingListGroup, PackingListItem } from "@/types/api";
import type { ItemPlace } from "./itemOrder";
import type { SortBlock } from "./ungroupedPlacement";

/**
 * D-03：行のどこをつかんでも並べ替えられる。キーボードは行にカーソルを合わせ、
 * スペースで持ち上げて上下の矢印キーで動かす。
 */
export function useItemSortSensors() {
  return useDragSensors(sortableKeyboardCoordinates);
}

// 行が並べ替え（dnd-kit）に持たせるもの
export type ItemSortData = {
  // どのグループの行か（未分類は null）
  groupId: number | null;
  // D-295：どの区切りの行か（未分類はグループの間・上にも分かれるので、区切りのIDで持つ）。
  // 省略したら groupId の区切り（未分類がいちばん下だけの、まとめて追加のプレビュー）
  section?: string;
  // D-254：チェック済みを表示している間に、グループに入れると下（チェック済みの側）に並ぶ項目か
  sinks?: boolean;
  // D-254：チェック済みを表示している間だけ。上（未チェックの側）と下（チェック済みの側）のどちらに並んでいるか
  side?: "top" | "bottom";
};

// D-98：グループの区切りもドラッグの相手になるので、持ち物のID（数）と分けた文字のIDにする
const SECTION_PREFIX = "section-";
const UNGROUPED = "ungrouped";
// D-295：グループのすぐ上（前のグループとの間・いちばん上）の未分類
const ABOVE_PREFIX = `${SECTION_PREFIX}above-`;

export function sectionId(groupId: number | null): string {
  return `${SECTION_PREFIX}${groupId ?? UNGROUPED}`;
}

/** D-295：未分類の項目の区切り。どのグループのすぐ上か（null はいちばん下） */
export function ungroupedSectionId(aboveGroupId: number | null): string {
  return aboveGroupId === null
    ? sectionId(null)
    : `${ABOVE_PREFIX}${aboveGroupId}`;
}

/** D-295：見出しを動かすときに並ぶ区切り（SortBlock）のID */
export function blockId(block: SortBlock): string {
  return block.above
    ? ungroupedSectionId(block.groupId)
    : sectionId(block.groupId);
}

export function isAboveSection(id: UniqueIdentifier): boolean {
  return typeof id === "string" && id.startsWith(ABOVE_PREFIX);
}

/** D-295：区切りに置いた項目の所属（グループ）と、未分類の置き場所（どのグループのすぐ上か） */
export function placeOfSection(id: string): ItemPlace {
  return isAboveSection(id)
    ? { groupId: null, aboveGroupId: Number(id.slice(ABOVE_PREFIX.length)) }
    : { groupId: groupIdOfSection(id), aboveGroupId: null };
}

/** ドラッグの相手（行か区切り）が、どの区切りのものか。分からなければ undefined */
export function sectionOfTarget(target: {
  id: UniqueIdentifier;
  data: { current?: unknown };
}): string | undefined {
  if (isSectionId(target.id)) return target.id;
  const data = target.data.current as ItemSortData | undefined;
  return data && (data.section ?? sectionId(data.groupId));
}

export function isSectionId(id: UniqueIdentifier): id is string {
  return typeof id === "string" && id.startsWith(SECTION_PREFIX);
}

// 区切りのIDから、グループのID（未分類は null）を取り出す
export function groupIdOfSection(id: string): number | null {
  const rest = id.slice(SECTION_PREFIX.length);
  return rest === UNGROUPED ? null : Number(rest);
}

// 区切り（グループ・未分類）の境目で、となりの区切りへ移す位置（detectItemTarget）。
// 境目の上に置いたときと下に置いたときの真ん中から、これだけ先まで動かしたら移す（境目で行き来させない）
const BOUNDARY_HYSTERESIS = 6;
const BOUNDARY_HYSTERESIS_MIN = 2;
// 2つの置き場所が近いとき（SC-07 のグループと未分類の間は12px）は、行き来させない幅も狭める（間隔の4分の1まで）。
// 幅が間隔の半分あると、移した行を元の位置ちょうどへ戻しても元の区切りに戻らない
function boundaryHysteresis(distance: number): number {
  return Math.max(
    BOUNDARY_HYSTERESIS_MIN,
    Math.min(BOUNDARY_HYSTERESIS, Math.abs(distance) / 4),
  );
}
// 上へ移すとき、指は、今の区切りの上端から「動かしている行の高さ − これ」より上にあること。
// 移した後に指が元の区切りへ入り直すと、移す・戻すを止まらずに繰り返すため
const BOUNDARY_MARGIN = 12;

/**
 * 項目を指やマウスで動かしているときの相手。
 * - 区切り（グループ・未分類）は、その時点の画面の位置で選ぶ。項目を別の区切りへ移した直後は dnd-kit の測った位置が古く、
 *   古い位置で選ぶと、元の区切りへ移し戻して行き来する。区切りの間のすき間は、上の区切りとして扱う。
 * - 上のグループの最後へ入れやすくする（利用者の報告）。区切りの境目では、動かしている行が、境目の上に置いたときと
 *   下に置いたときのどちらに近いかで、となりの区切りへ移す。上のグループの行まで指を進めてから移すと、
 *   移した直後に上の行と入れ替わり、最後に置ける幅がほとんど残らない。
 * - 区切りに見えている項目がなければ（空のグループ・全部チェック済みで隠している未分類）、区切りそのものを相手にする。
 * - D-295：グループの間・いちばん上の未分類は、項目がなくても区切りにする（高さは見出しの前の余白の分だけ）。
 *   狭くて指では入りにくいので、項目があるときと同じく境目の決め方で入れる。いちばん上は、行1つ分まで上に出ていても受ける。
 * stayInList（まとめて追加のプレビュー）：浮かせた行を一覧の枠の中に留めている（restrictToScrollArea）ので、
 * 指が一覧の上下の外まで出ている間は、留まっている行の真ん中を指の位置として扱い、上下の端の余白も端の区切りとして扱う
 * （いちばん下の未分類より少し下へ動かしても、未分類に入る）。
 */
function detectItemTarget(
  args: Parameters<CollisionDetection>[0],
  pointer: { x: number; y: number },
  stayInList: boolean,
): Collision[] {
  const { active, collisionRect, droppableContainers, droppableRects } = args;
  // 項目を動かしている間、区切りは transform で動かさないので、画面の位置をそのまま使える
  const sections = droppableContainers
    .flatMap((container) => {
      const rect = container.node.current?.getBoundingClientRect();
      return isSectionId(container.id) && rect
        ? [{ id: container.id, rect }]
        : [];
    })
    .sort((a, b) => a.rect.top - b.rect.top);
  if (sections.length === 0) return [];
  const first = sections[0].rect;
  const last = sections[sections.length - 1].rect;
  let y = pointer.y;
  if (stayInList) {
    if (y < collisionRect.top || y > collisionRect.bottom) {
      y = collisionRect.top + collisionRect.height / 2;
    }
    y = Math.min(Math.max(y, first.top), last.bottom);
  }
  // 指がリストの外に出たときは、仮表示の位置へ勝手に保存しない（離すと動かす前に戻る）
  const top = isAboveSection(sections[0].id)
    ? first.top - collisionRect.height
    : first.top;
  if (y < top || y > last.bottom) return [];
  let index = 0;
  sections.forEach(({ rect }, at) => {
    if (y >= rect.top) index = at;
  });
  const section = sections[index];
  if (pointer.x < section.rect.left || pointer.x > section.rect.right) {
    return [];
  }
  const rowsOf = (id: string) =>
    droppableContainers.flatMap((container) => {
      const rect = droppableRects.get(container.id);
      const data = container.data.current as ItemSortData | undefined;
      return !isSectionId(container.id) &&
        rect &&
        sectionOfTarget(container) === id
        ? [{ id: container.id, rect, side: data?.side }]
        : [];
    });
  // D-254：チェック済みを表示している間は未チェックを上・チェック済みを下に並べるので、移した先で最後（先頭）に
  // 並ぶとは限らない。並ばないときは境目では移さず、指がその区切りへ入ってから移す
  const sinks = Boolean(
    (active.data.current as ItemSortData | undefined)?.sinks,
  );
  const rows = rowsOf(section.id);
  const activeRect = rows.find((row) => row.id === active.id)?.rect;
  if (activeRect) {
    // 区切りの境目：動かしている行の真ん中が、境目の上（上の区切りの最後）と下（下の区切りの先頭）のどちらに置いたときの
    // 真ん中に近いかで決める。between はその2つの真ん中（行の高さの半分は両方に足すので、行の上端どうしの真ん中に足す）
    const height = activeRect.height;
    const dragged = collisionRect.top + collisionRect.height / 2;
    const above = index > 0 ? sections[index - 1] : undefined;
    const firstTop = Math.min(...rows.map((row) => row.rect.top));
    if (
      above &&
      (sinks || rowsOf(above.id).every((row) => row.side !== "bottom"))
    ) {
      const between = (firstTop + above.rect.bottom) / 2 + height / 2;
      const margin = boundaryHysteresis(firstTop - above.rect.bottom);
      // 先頭でない行は、先頭の行の上端を越えてから移す（区切りの先頭に置ける幅を残す）
      const enter =
        activeRect.top <= firstTop
          ? between - margin
          : Math.min(between - margin, firstTop);
      if (dragged < enter && y < section.rect.top + height - BOUNDARY_MARGIN) {
        return [{ id: above.id }];
      }
    }
    // 区切りの最後の行は、同じ決め方で下の区切りの先頭へ移す（上へ移した行を元の位置へ戻したら、元の区切りに戻る）。
    // 下の区切りに行がなければ、指がその区切りへ入ってから移す（グループの間の未分類だけは、置いたときの位置が決まるので同じ）
    const below = sections[index + 1];
    const lastRow = rows.reduce((last, row) =>
      row.rect.top > last.rect.top ? row : last,
    );
    // 上の区切りから入って最後まで動かした行は、測った位置が入ったとき（先頭）のまま。いちばん近い行が最後の行なら、
    // 最後に並んでいるとみなす（みなさないと、狭いグループの間へ上から入れられない、D-295）
    const [nearest] = closestCenter({
      ...args,
      droppableContainers: droppableContainers.filter((container) =>
        rows.some((row) => row.id === container.id),
      ),
    });
    const isLast =
      activeRect.top >= lastRow.rect.top || nearest?.id === lastRow.id;
    if (below && isLast) {
      const currentTop = lastRow.rect.top + lastRow.rect.height - height;
      const belowRows = rowsOf(below.id);
      const [firstBelow] = [...belowRows].sort(
        (a, b) => a.rect.top - b.rect.top,
      );
      if (
        (firstBelow || isAboveSection(below.id)) &&
        !(sinks && belowRows.some((row) => row.side === "top"))
      ) {
        // グループの間の未分類は、最後の1件が出ると区切りの前の余白もなくなり、下がその分も上がる
        const vanishing =
          isAboveSection(section.id) && rows.length === 1
            ? activeRect.top - section.rect.top
            : 0;
        const slot =
          (firstBelow?.rect.top ?? below.rect.bottom) - height - vanishing;
        const between = (slot + currentTop) / 2 + height / 2;
        if (
          dragged > between + boundaryHysteresis(slot - currentTop) &&
          y > below.rect.top - height
        ) {
          return [{ id: firstBelow?.id ?? below.id }];
        }
      }
    }
  }

  const inSection = droppableContainers.filter(
    (container) =>
      !isSectionId(container.id) && sectionOfTarget(container) === section.id,
  );
  if (inSection.length === 0) return [{ id: section.id }];
  return closestCenter({ ...args, droppableContainers: inSection });
}

// グループの見出しを動かしているとき・キーボードで動かしているときの相手。それ以外（指やマウスで項目）は undefined
function detectWithoutPointer(
  args: Parameters<CollisionDetection>[0],
): Collision[] | undefined {
  if (isSectionId(args.active.id)) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (container) =>
          isSectionId(container.id) &&
          container.id !== sectionId(null) &&
          !isEmptyAbove(container),
      ),
    });
  }
  if (args.pointerCoordinates) return undefined;
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter(
      // D-295：グループの間・いちばん上は、項目がなくても矢印キーで置ける
      (container) => !isSectionId(container.id) || isEmptyAbove(container),
    ),
  });
}

// 項目のない、グループの間・いちばん上の未分類（UngroupedAboveSection が data に持たせる）
function isEmptyAbove(container: {
  id: UniqueIdentifier;
  data: { current?: unknown };
}): boolean {
  return (
    isAboveSection(container.id) &&
    (container.data.current as { empty?: boolean } | undefined)?.empty === true
  );
}

/**
 * D-98：グループの見出しを動かしているときは、ほかのグループの区切りと入れ替える（いちばん下の未分類は最後のまま）。
 * D-295：グループの間・上に置いた未分類の項目も、その場所の項目をひとまとまりにして入れ替える相手にする。
 * 持ち物を動かしているときは、指やマウスがあるグループの中でいちばん近い持ち物を相手にする（detectItemTarget）。
 * キーボードは指の位置がないので、いちばん近い持ち物を相手にする。
 */
export const detectSortTarget: CollisionDetection = (args) =>
  detectWithoutPointer(args) ??
  (args.pointerCoordinates
    ? detectItemTarget(args, args.pointerCoordinates, false)
    : []);

/**
 * まとめて追加のプレビュー（SC-07-26、D-165・D-168）の相手。SC-07 と同じ判定で、浮かせた行を一覧の枠の中に留めている分だけ違う
 * （detectItemTarget の stayInList）。項目のない未分類は、未分類の区切りそのものが相手になり、呼ぶ側は入った時点で移す（D-217）。
 */
export const detectPreviewSortTarget: CollisionDetection = (args) =>
  detectWithoutPointer(args) ??
  (args.pointerCoordinates
    ? detectItemTarget(args, args.pointerCoordinates, true)
    : []);

// 上下だけに動かし、横にはずれないようにする
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({
  ...transform,
  x: 0,
});

// D-125：まとめ表示の分割表示では、持ち上げた行を、そのリストのスクロールする範囲（一番近い入れ物）の中に留める。
// 留めないと、もう一方のリストの上に重なって見え、範囲の外へ隠れた行が移動先になる。
// 範囲の端に近づけたときは、dnd-kit がその範囲の中をスクロールする
export const restrictToScrollArea: Modifier = ({
  transform,
  draggingNodeRect,
  scrollableAncestorRects,
}) => {
  const bounds = scrollableAncestorRects[0];
  if (!draggingNodeRect || !bounds) return transform;
  if (draggingNodeRect.top + transform.y < bounds.top) {
    return { ...transform, y: bounds.top - draggingNodeRect.top };
  }
  if (draggingNodeRect.bottom + transform.y > bounds.bottom) {
    return { ...transform, y: bounds.bottom - draggingNodeRect.bottom };
  }
  return transform;
};

// 画面読み上げで伝える文。dnd-kit の既定は英語なので、日本語にする
export const screenReaderInstructions: ScreenReaderInstructions = {
  draggable:
    "並べ替えるときは、項目の行（またはグループの見出し）でスペースキーを押して持ち上げ、上下の矢印キーで動かし、スペースキーで置きます。Escキーでやめます。",
};

export function itemSortAnnouncements(
  items: PackingListItem[],
  groups: PackingListGroup[],
): Announcements {
  const groupName = (groupId: number | null) =>
    groups.find((group) => group.id === groupId)?.name ?? "";
  const sectionName = (id: string) => {
    const { groupId, aboveGroupId } = placeOfSection(id);
    if (aboveGroupId !== null) return `「${groupName(aboveGroupId)}」の上`;
    return groupId === null ? "「未分類」" : `「${groupName(groupId)}」`;
  };
  const nameOf = (id: UniqueIdentifier) =>
    isSectionId(id)
      ? sectionName(id)
      : (items.find((item) => item.id === id)?.name ?? "");
  // 持ち物の上なら何番目か、グループの区切りの上ならそのグループ
  const placeOf = (id: UniqueIdentifier) =>
    isSectionId(id)
      ? sectionName(id)
      : `${items.findIndex((item) => item.id === id) + 1}番目`;

  return {
    onDragStart: ({ active }) => `${nameOf(active.id)}を持ち上げました。`,
    onDragOver: ({ active, over }) =>
      over
        ? `${nameOf(active.id)}を${placeOf(over.id)}へ動かしています。`
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)}を${placeOf(over.id)}に置きました。`
        : `${nameOf(active.id)}を元の位置に戻しました。`,
    onDragCancel: ({ active }) =>
      `${nameOf(active.id)}の並べ替えをやめました。`,
  };
}
