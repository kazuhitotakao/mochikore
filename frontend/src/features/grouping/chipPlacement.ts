import { arrangedDraft, type Draft } from "./draft";

// D-180：グループ整理（SC-09）で、項目を置く位置を決める。
// 丸・未分類の欄は折り返して並ぶ項目（チップ）なので、指の位置から「どの欄の何番目の前か」を画面の位置で決める。
// 動かしている項目は元の場所から詰め（D-225）、置く位置（今と同じなら元の場所）にすき間（data-chip-gap）を出す。
// 詰めた欄も離すまで高さを減らさない（chipListHeights）。欄の高さが増えるのは置く欄だけで、その上端は動かないので、
// 指の下の欄が入れ替わり続けない。
// D-227：位置の変わった欄・項目は前の位置からなめらかに動かす（useDragMotion）。置く位置は、動きの途中の見た目ではなく
// 動き終わった後の位置（settledRect）で決める。見た目で決めると、動いている間に指の下が変わり、すき間が行き来する

// 欄（丸・未分類）に付ける印。値はグループの key、未分類は空文字
export const DROP_KEY_ATTR = "data-drop-key";
// 項目（チップ）に付ける印。値は、その欄に出している項目の中の番号
export const CHIP_SEQ_ATTR = "data-chip-seq";
// D-225：欄の中の、項目の並びに付ける印
export const CHIP_LIST_ATTR = "data-chip-list";
// すき間（置く位置）に付ける印
export const CHIP_GAP_ATTR = "data-chip-gap";
// D-185：「＋ グループを追加」に付ける印。項目をここで離すと、新しいグループを作ってそこへ入れる
export const NEW_GROUP_DROP_ATTR = "data-new-group-drop";
// D-227：位置が変わったらなめらかに動かす欄・項目に付ける印。値は欄・項目ごとの名前（描き直しの前後で同じもの）
export const MOTION_ATTR = "data-motion";
// D-227：なめらかに動かす動き（Web Animations）の名前。ほかの動き（丸の並べ替えなど）と見分ける
export const MOTION_ANIMATION_ID = "sc09-motion";

// 指の位置の判定。どの欄の、出している項目の何番目の前に置くか（end はその欄の最後）。keep は、すき間の上なので今のまま。
// たたんだ丸は項目を描いていないので、最後は画面の項目の数ではなく end で表す。newGroup は「＋ グループを追加」の上（D-185）
export type DropHit =
  | { groupKey: string | null; index: number | "end" }
  | { groupKey: string | null; keep: true }
  | { newGroup: true };

// 置ける所（丸・未分類の欄と「＋ グループを追加」）を、画面の順に
function dropTargets(): NodeListOf<HTMLElement> {
  return document.querySelectorAll<HTMLElement>(
    `[${DROP_KEY_ATTR}], [${NEW_GROUP_DROP_ATTR}]`,
  );
}

export type Point = { x: number; y: number };

// D-227：なめらかに動かしている途中のずれ。element と、その上にある動かしている途中の欄の分を合わせる（なければ 0）
export function motionShift(element: Element | null): Point {
  let x = 0;
  let y = 0;
  for (
    let node = element?.closest(`[${MOTION_ATTR}]`) ?? null;
    node;
    node = node.parentElement?.closest(`[${MOTION_ATTR}]`) ?? null
  ) {
    if (
      !node
        .getAnimations()
        .some((animation) => animation.id === MOTION_ANIMATION_ID)
    ) {
      continue;
    }
    const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    x += matrix.m41;
    y += matrix.m42;
  }
  return { x, y };
}

// D-227：動き終わった後の位置（なめらかに動かしている途中のずれを除く）
function settledRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect();
  const shift = motionShift(element);
  return shift.x === 0 && shift.y === 0
    ? rect
    : new DOMRect(rect.x - shift.x, rect.y - shift.y, rect.width, rect.height);
}

// D-225：欄ごとの、項目の並びの高さ（key はグループの key、未分類は空文字）。元の場所を詰める前に測り、離すまでこの高さを保つ
export function chipListHeights(): Record<string, number> {
  const heights: Record<string, number> = {};
  for (const area of document.querySelectorAll<HTMLElement>(
    `[${DROP_KEY_ATTR}]`,
  )) {
    const list = area.querySelector<HTMLElement>(`[${CHIP_LIST_ATTR}]`);
    if (list) {
      heights[area.getAttribute(DROP_KEY_ATTR) ?? ""] =
        list.getBoundingClientRect().height;
    }
  }
  return heights;
}

// 同じ行とみなす上端のずれ。折り返した行は上端がそろう
const ROW_TOLERANCE_PX = 2;
// 行と行の間（gap-y-2）の半分。行の上下にこれだけ入っていれば、その行とする
const ROW_MARGIN_PX = 4;
// キーボードで、項目の左端・右端からこれだけ内側を指の位置にする（その項目の前・後ろになる）
const KEYBOARD_EDGE_PX = 2;

function contains(rect: DOMRect, point: Point): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

type ChipBox = { rect: DOMRect; seq: number | null };

function chipBoxes(area: HTMLElement): ChipBox[] {
  return [
    ...area.querySelectorAll<HTMLElement>(
      `[${CHIP_SEQ_ATTR}], [${CHIP_GAP_ATTR}]`,
    ),
  ].map((element) => {
    const seq = element.getAttribute(CHIP_SEQ_ATTR);
    return {
      rect: settledRect(element),
      seq: seq === null ? null : Number(seq),
    };
  });
}

// 項目を、上端のそろった行に分ける（上の行から、行の中は左から）
function rowsOf(boxes: ChipBox[]): ChipBox[][] {
  const rows: ChipBox[][] = [];
  for (const box of [...boxes].sort(
    (a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left,
  )) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].rect.top - box.rect.top) <= ROW_TOLERANCE_PX) {
      row.push(box);
    } else {
      rows.push([box]);
    }
  }
  return rows;
}

function rowTop(row: ChipBox[]): number {
  return Math.min(...row.map((box) => box.rect.top));
}

function rowBottom(row: ChipBox[]): number {
  return Math.max(...row.map((box) => box.rect.bottom));
}

function groupKeyOf(area: HTMLElement): string | null {
  return area.getAttribute(DROP_KEY_ATTR) || null;
}

/**
 * 指（キーボードは動かしている項目の真ん中）の位置にある欄と、置く位置。欄の外なら null。
 * - 項目の並ぶ範囲の上（見出しの行・見出しとの間）では、その欄の先頭に置く（D-228、利用者が選んだ。項目が1つだけのときに上へ置くと、
 *   先頭に入れたいのに後ろに入っていた）。
 * - 項目の並ぶ範囲の下の空き、たたんだ丸、項目のない欄では、その欄の最後に置く（利用者が選んだ）。
 * - 項目の並ぶ範囲では、指のある行で、真ん中が指より右にある最初の項目の前に置く（なければその行の最後の後ろ）。
 * - すき間の上・すき間の隣なら、今の位置のまま（keep）。
 * - 「＋ グループを追加」の上なら newGroup（D-185）。
 */
export function dropHitAt(point: Point): DropHit | null {
  for (const area of dropTargets()) {
    if (!contains(settledRect(area), point)) continue;
    if (area.hasAttribute(NEW_GROUP_DROP_ATTR)) return { newGroup: true };
    const groupKey = groupKeyOf(area);
    const rows = rowsOf(chipBoxes(area));
    if (
      rows.length === 0 ||
      point.y > rowBottom(rows[rows.length - 1]) + ROW_MARGIN_PX
    ) {
      return { groupKey, index: "end" };
    }
    // D-228：項目の並ぶ範囲より上では、先頭の項目の前に置く（先頭がすき間なら今のまま）
    if (point.y < rowTop(rows[0]) - ROW_MARGIN_PX) {
      const first = rows[0][0];
      return first.seq === null
        ? { groupKey, keep: true }
        : { groupKey, index: first.seq };
    }

    // 指のある行。行の間なら近い方の行
    const row =
      rows.find(
        (candidate) =>
          point.y >= rowTop(candidate) - ROW_MARGIN_PX &&
          point.y <= rowBottom(candidate) + ROW_MARGIN_PX,
      ) ??
      rows.reduce((nearest, candidate) => {
        const distance = (target: ChipBox[]) =>
          Math.min(
            Math.abs(point.y - rowTop(target)),
            Math.abs(point.y - rowBottom(target)),
          );
        return distance(candidate) < distance(nearest) ? candidate : nearest;
      });

    const next = row.find(
      (box) => box.rect.left + box.rect.width / 2 > point.x,
    );
    const target = next ?? row[row.length - 1];
    if (target.seq === null) return { groupKey, keep: true };
    return { groupKey, index: next ? target.seq : target.seq + 1 };
  }
  return null;
}

/**
 * キーボードで置ける場所の候補（指の位置）を、読む順（欄の順・上の行から・行の中は左から）に並べる。
 * 項目のある欄は各項目の前と各行の最後の後ろ、たたんだ丸・項目のない欄・「＋ グループを追加」は真ん中（欄はその最後に置く）。
 */
export function keyboardDropPoints(): Point[] {
  const points: Point[] = [];
  for (const area of dropTargets()) {
    const rows = area.hasAttribute(NEW_GROUP_DROP_ATTR)
      ? []
      : rowsOf(chipBoxes(area));
    if (rows.length === 0) {
      const rect = settledRect(area);
      points.push({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      continue;
    }
    for (const row of rows) {
      const y = (rowTop(row) + rowBottom(row)) / 2;
      for (const box of row) {
        points.push({ x: box.rect.left + KEYBOARD_EDGE_PX, y });
      }
      points.push({ x: row[row.length - 1].rect.right - KEYBOARD_EDGE_PX, y });
    }
  }
  return points;
}

/**
 * D-180：キーボードの矢印キーで、次に試す場所の順。左右は読む順で隣から（行の端では次の行・次の欄へ）、
 * 上下はその向きにある近い順。from は今の位置（動かしている項目の真ん中）。
 */
export function keyboardCandidates(code: string, from: Point): Point[] {
  const points = keyboardDropPoints();
  if (points.length === 0) return [];
  const distance = (point: Point) =>
    Math.hypot(point.x - from.x, point.y - from.y);

  if (code === "ArrowLeft" || code === "ArrowRight") {
    // 今の位置にいちばん近い候補から、読む順に進む（戻る）
    const current = points.reduce(
      (nearest, point, index) =>
        distance(point) < distance(points[nearest]) ? index : nearest,
      0,
    );
    return code === "ArrowRight"
      ? points.slice(current + 1)
      : points.slice(0, current).reverse();
  }
  return points
    .filter((point) =>
      code === "ArrowDown" ? point.y > from.y + 1 : point.y < from.y - 1,
    )
    .sort((a, b) => distance(a) - distance(b));
}

export type Placement = {
  groupKey: string | null;
  // 欄に出している項目の中で、すき間を出す番号（その番号の項目の前）
  index: number;
  draft: Draft;
};

/**
 * 動かしている項目（選んだ項目はまとめて、今の順番のまま）を、groupKey の欄の index 番目の前（end は最後）に置いた下書き。
 * shown はその欄に出している項目のID（今の順番）。全体の順番では、置く位置の後ろにある最初の動かさない項目の前
 * （なければ前にある最後の動かさない項目の後ろ）に入れる。隠したチェック済みの位置は動かさない（D-95）。
 * 欄に動かさない項目がなければ（空のグループなど）、全体の順番は変えずに所属だけを変える（SC-07 と同じ）。
 * D-295：未分類の欄では、SC-07 での場所（どのグループの上か）を、置く位置の後ろの項目にそろえる。欄の最後では、
 * 未分類の中で動かしたなら前の項目にそろえ、グループから出したならいちばん下に置く。
 * 何も変わらなければ null。
 */
export function placeItems(
  draft: Draft,
  movingIds: readonly number[],
  groupKey: string | null,
  shown: readonly number[],
  position: number | "end",
): Placement | null {
  const index = position === "end" ? shown.length : position;
  const moving = new Set(movingIds);
  const after = shown.slice(index).find((id) => !moving.has(id));
  const before = after
    ? undefined
    : shown
        .slice(0, index)
        .reverse()
        .find((id) => !moving.has(id));

  let order = draft.order;
  if (after !== undefined || before !== undefined) {
    const rest = draft.order.filter((id) => !moving.has(id));
    const at =
      after !== undefined
        ? rest.indexOf(after)
        : rest.indexOf(before as number) + 1;
    order = [
      ...rest.slice(0, at),
      ...draft.order.filter((id) => moving.has(id)),
      ...rest.slice(at),
    ];
  }

  const assignment = { ...draft.assignment };
  for (const id of movingIds) assignment[id] = groupKey;
  const changed =
    order.some((id, position) => id !== draft.order[position]) ||
    movingIds.some((id) => (draft.assignment[id] ?? null) !== groupKey);
  if (!changed) return null;

  const above = { ...draft.above };
  const wasUngrouped = (id: number) => (draft.assignment[id] ?? null) === null;
  const neighbor =
    after ?? (movingIds.every(wasUngrouped) ? before : undefined);
  const alone = after === undefined && before === undefined;
  for (const id of movingIds) {
    // 欄にほかの項目がなければ、もともと未分類の項目は今の場所のまま
    if (groupKey === null && alone && wasUngrouped(id)) continue;
    const place = neighbor === undefined ? undefined : draft.above[neighbor];
    if (groupKey === null && place !== undefined) above[id] = place;
    else delete above[id];
  }

  // すき間は、動かさない項目のすぐ前（後ろ）に出す。間にある動かしている項目（詰めた元の場所）はまたがない
  const gapIndex =
    after !== undefined
      ? shown.indexOf(after)
      : before !== undefined
        ? shown.indexOf(before) + 1
        : shown.length;
  return {
    groupKey,
    index: gapIndex,
    draft: arrangedDraft({ ...draft, assignment, above, order }),
  };
}

export function samePlacement(
  a: Placement | null,
  b: Placement | null,
): boolean {
  return a === b || (a?.groupKey === b?.groupKey && a?.index === b?.index);
}
