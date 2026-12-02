"use client";

import type {
  Announcements,
  ClientRect,
  Collision,
  CollisionDetection,
  DroppableContainer,
  Modifier,
  ScreenReaderInstructions,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { closestCenter } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useDragSensors } from "@/components/dragSensors";
import type { PackingListGroup, PackingListItem } from "@/types/api";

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
  // D-122：繰り返し利用のグループに入れると、下（チェック済みの側）に並ぶ項目か
  sinks?: boolean;
  // D-122：繰り返し利用のグループの行だけ。上（未チェックの側）と下（チェック済みの側）のどちらに並んでいるか
  side?: "top" | "bottom";
};

// D-98：グループの区切りもドラッグの相手になるので、持ち物のID（数）と分けた文字のIDにする
const SECTION_PREFIX = "section-";
const UNGROUPED = "ungrouped";

export function sectionId(groupId: number | null): string {
  return `${SECTION_PREFIX}${groupId ?? UNGROUPED}`;
}

export function isSectionId(id: UniqueIdentifier): id is string {
  return typeof id === "string" && id.startsWith(SECTION_PREFIX);
}

// 区切りのIDから、グループのID（未分類は null）を取り出す
export function groupIdOfSection(id: string): number | null {
  const rest = id.slice(SECTION_PREFIX.length);
  return rest === UNGROUPED ? null : Number(rest);
}

// D-111：行の高さのうち、上下それぞれこの割合の端に入ったら並べ替え、残りの真ん中なら重ねてグループにする
const COMBINE_EDGE_RATIO = 0.25;

type CombineData = { combineWith: number };

/**
 * D-111：持ち物を重ねている相手（未分類の持ち物のID）。重ねていなければ null。
 * 相手の判定（detectUngroupedTarget）が、並べ替えの相手と一緒に返す。
 */
export function combineTargetOf(collisions: Collision[] | null): number | null {
  const data = collisions?.[0]?.data as Partial<CombineData> | undefined;
  return typeof data?.combineWith === "number" ? data.combineWith : null;
}

/**
 * D-111・D-98：未分類の欄で持ち物を動かしているときの相手。位置は、周りの行をずらす前の元の位置で比べる。
 * 動かしている行の中心が、ほかの持ち物の行の真ん中にあれば、その持ち物に重ねる（周りの行は動かさない）。
 * 並べ替えの相手は、行の端（下へ動かすときは下の端、上へは上の端）まで入ったときに変える。
 * 境目で入れ替えると、真ん中へ届く前に相手の行がずれて逃げるため。重ねる相手はまだずれていないので、見た目の位置と同じになる。
 */
export function detectUngroupedTarget(
  args: Parameters<CollisionDetection>[0],
  targets: DroppableContainer[],
): Collision[] {
  const { active, collisionRect, droppableRects } = args;
  const y = collisionRect.top + collisionRect.height / 2;
  const rows = targets.flatMap((container) => {
    const rect = droppableRects.get(container.id);
    return container.id !== active.id && rect
      ? [{ id: container.id, rect }]
      : [];
  });
  const edge = (rect: ClientRect) => rect.height * COMBINE_EDGE_RATIO;
  const combine = rows.find(
    ({ rect }) => y >= rect.top + edge(rect) && y <= rect.bottom - edge(rect),
  );
  const data = combine ? { combineWith: Number(combine.id) } : undefined;

  const activeRect = targets.some((container) => container.id === active.id)
    ? droppableRects.get(active.id)
    : undefined;
  if (!activeRect) {
    // 別のグループから入ってきた直後。重ねているときは元の場所のまま待ち、未分類の行をずらさない
    if (combine) return [{ id: active.id, data }];
    return closestCenter({ ...args, droppableContainers: targets });
  }

  // 下の行は上から、上の行は近い順に見て、端まで入った最も遠い行を相手にする。どこにも入っていなければ元の場所
  let overId: UniqueIdentifier = active.id;
  const below = rows
    .filter(({ rect }) => rect.top > activeRect.top)
    .sort((a, b) => a.rect.top - b.rect.top);
  for (const { id, rect } of below) {
    if (y > rect.bottom - edge(rect)) overId = id;
  }
  const above = rows
    .filter(({ rect }) => rect.top < activeRect.top)
    .sort((a, b) => b.rect.top - a.rect.top);
  for (const { id, rect } of above) {
    if (y < rect.top + edge(rect)) overId = id;
  }
  return [{ id: overId, data }];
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
 *   古い位置で選ぶと、元の区切りへ移し戻して行き来する。グループの間のすき間は、上のグループとして扱う。
 * - 上のグループの最後へ入れやすくする（利用者の報告）。区切りの境目では、動かしている行が、境目の上に置いたときと
 *   下に置いたときのどちらに近いかで、となりの区切りへ移す。上のグループの行まで指を進めてから移すと、
 *   移した直後に上の行と入れ替わり、最後に置ける幅がほとんど残らない。
 * - 区切りに見えている項目がなければ（空のグループ・全部チェック済みで隠している未分類）、区切りそのものを相手にする。
 * stayInList（まとめて追加のプレビュー）：浮かせた行を一覧の枠の中に留めている（restrictToScrollArea）ので、
 * 指が一覧の上下の外まで出ている間は、留まっている行の真ん中を指の位置として扱い、上下の端の余白も端の区切りとして扱う
 * （いちばん下の置き場所の枠より少し下で離しても、枠に入る）。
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
  if (y < first.top || y > last.bottom) return [];
  let index = 0;
  sections.forEach(({ rect }, at) => {
    if (y >= rect.top) index = at;
  });
  const section = sections[index];
  if (pointer.x < section.rect.left || pointer.x > section.rect.right) {
    return [];
  }
  const groupId = groupIdOfSection(section.id);
  const rowsOf = (id: number | null) =>
    droppableContainers.flatMap((container) => {
      const rect = droppableRects.get(container.id);
      const data = container.data.current as ItemSortData | undefined;
      return !isSectionId(container.id) && rect && data?.groupId === id
        ? [{ id: container.id, rect, side: data.side }]
        : [];
    });
  // D-122：繰り返し利用のグループは未チェックを上・チェック済みを下に並べるので、移した先で最後（先頭）に並ぶとは限らない。
  // 並ばないときは境目では移さず、指がその区切りへ入ってから移す
  const sinks = Boolean(
    (active.data.current as ItemSortData | undefined)?.sinks,
  );
  const rows = rowsOf(groupId);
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
      (sinks ||
        rowsOf(groupIdOfSection(above.id)).every(
          (row) => row.side !== "bottom",
        ))
    ) {
      const between = (firstTop + above.rect.bottom) / 2 + height / 2;
      const margin = boundaryHysteresis(firstTop - above.rect.bottom);
      // 先頭でない行は、先頭の行の上端を越えてから移す（未分類の先頭に置ける幅を残す。未分類は行の端まで入ってから入れ替える）
      const enter =
        activeRect.top <= firstTop
          ? between - margin
          : Math.min(between - margin, firstTop);
      if (dragged < enter && y < section.rect.top + height - BOUNDARY_MARGIN) {
        return [{ id: above.id }];
      }
    }
    // 区切りの最後の行は、同じ決め方で下の区切りの先頭へ移す（上へ移した行を元の位置へ戻したら、元の区切りに戻る）。
    // 下の区切りに行がなければ、指がその区切りへ入ってから移す
    const below = sections[index + 1];
    const lastTop = Math.max(...rows.map((row) => row.rect.top));
    if (below && activeRect.top >= lastTop) {
      const belowRows = rowsOf(groupIdOfSection(below.id));
      const [firstBelow] = [...belowRows].sort(
        (a, b) => a.rect.top - b.rect.top,
      );
      if (
        firstBelow &&
        !(sinks && belowRows.some((row) => row.side === "top"))
      ) {
        const slot = firstBelow.rect.top - height;
        const between = (slot + activeRect.top) / 2 + height / 2;
        if (
          dragged > between + boundaryHysteresis(slot - activeRect.top) &&
          y > below.rect.top - height
        ) {
          return [{ id: firstBelow.id }];
        }
      }
    }
  }

  const inSection = droppableContainers.filter(
    (container) =>
      !isSectionId(container.id) &&
      (container.data.current as ItemSortData | undefined)?.groupId === groupId,
  );
  if (inSection.length === 0) return [{ id: section.id }];
  // 未分類では行の端まで入ってから入れ替えるので、元のグループが縮んでも先頭を狙った位置を2番目として扱わない
  return groupId === null
    ? detectUngroupedTarget(args, inSection)
    : closestCenter({ ...args, droppableContainers: inSection });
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
          isSectionId(container.id) && container.id !== sectionId(null),
      ),
    });
  }
  if (args.pointerCoordinates) return undefined;
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter(
      (container) => !isSectionId(container.id),
    ),
  });
}

/**
 * D-98：グループの見出しを動かしているときは、ほかのグループの区切りと入れ替える（未分類は最後のまま）。
 * 持ち物を動かしているときは、指やマウスがあるグループの中でいちばん近い持ち物を相手にする（detectItemTarget）。
 * 未分類の欄では、持ち物の行の真ん中に重ねるとグループにする相手にもなる（D-111、detectUngroupedTarget）。
 * キーボードは指の位置がないので、いちばん近い持ち物を相手にする（重ねる操作はしない）。
 */
export const detectSortTarget: CollisionDetection = (args) =>
  detectWithoutPointer(args) ??
  (args.pointerCoordinates
    ? detectItemTarget(args, args.pointerCoordinates, false)
    : []);

/**
 * まとめて追加のプレビュー（SC-07-26、D-165・D-168）の相手。SC-07 と同じ判定で、浮かせた行を一覧の枠の中に留めている分だけ違う
 * （detectItemTarget の stayInList）。項目のない未分類（置き場所の枠）は、未分類の区切りそのものが相手になる。
 * 呼ぶ側は、その上では移さず、離したときに移す。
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
  const groupName = (id: string) => {
    const groupId = groupIdOfSection(id);
    return groupId === null
      ? "未分類"
      : (groups.find((group) => group.id === groupId)?.name ?? "");
  };
  const nameOf = (id: UniqueIdentifier) =>
    isSectionId(id)
      ? `「${groupName(id)}」`
      : (items.find((item) => item.id === id)?.name ?? "");
  // 持ち物の上なら何番目か、グループの区切りの上ならそのグループ
  const placeOf = (id: UniqueIdentifier) =>
    isSectionId(id)
      ? `「${groupName(id)}」`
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
