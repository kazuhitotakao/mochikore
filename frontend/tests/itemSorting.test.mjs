import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { detectSortTarget, sectionId, ungroupedSectionId } =
  await import("../src/features/lists/itemSorting.ts");

// D-168・D-295：項目を動かしているときに、となりの区切りへ移す位置（行48px・区切りの前の余白12px）
const HEIGHT = 48;
const rect = (top, height) => ({
  top,
  height,
  bottom: top + height,
  left: 0,
  right: 300,
  width: 300,
});

/**
 * sections は画面の上から下への区切り（id・上端・高さ・測ってある行の上端）、dragTop は浮かせた行の上端。
 * 返すのは、入れ替える相手（行か区切り）の ID
 */
function targetOf(sections, activeId, dragTop) {
  const droppableRects = new Map();
  const droppableContainers = sections.flatMap(({ id, top, height, rows }) => {
    const box = rect(top, height);
    droppableRects.set(id, box);
    return [
      {
        id,
        node: { current: { getBoundingClientRect: () => box } },
        data: { current: {} },
      },
      ...rows.map(([rowId, rowTop]) => {
        droppableRects.set(rowId, rect(rowTop, HEIGHT));
        return {
          id: rowId,
          node: { current: null },
          data: { current: { section: id } },
        };
      }),
    ];
  });
  const [hit] = detectSortTarget({
    active: { id: activeId, data: { current: {} } },
    collisionRect: rect(dragTop, HEIGHT),
    droppableContainers,
    droppableRects,
    pointerCoordinates: { x: 100, y: dragTop + HEIGHT / 2 },
  });
  return hit?.id;
}

const GROUP = sectionId(1);
const BELOW = sectionId(null);

// グループの行は 1・2、動かしている行は 9。グループのすぐ下に、未分類の行 3
const inGroup = (rows) => [
  { id: ungroupedSectionId(1), top: -12, height: 12, rows: [] },
  { id: GROUP, top: 0, height: 44 + HEIGHT * 3, rows },
  { id: BELOW, top: 188, height: 60, rows: [[3, 200]] },
];

test("グループの最後の行を元の位置へ下げると、下の未分類へ移す", () => {
  // 下から入った行は、最後の行の位置で測ってある
  const sections = inGroup([
    [1, 44],
    [2, 92],
    [9, 140],
  ]);

  assert.equal(targetOf(sections, 9, 140), 9);
  assert.equal(targetOf(sections, 9, 152), 3);
});

test("上から入って最後まで動かした行も、同じ位置で下の未分類へ移す", () => {
  // 上から入った行は、測った位置が先頭のまま残る
  const sections = inGroup([
    [9, 44],
    [1, 92],
    [2, 140],
  ]);

  assert.equal(targetOf(sections, 9, 140), 2);
  assert.equal(targetOf(sections, 9, 152), 3);
  // 途中の行の位置では、グループの中で入れ替えるだけ
  assert.equal(targetOf(sections, 9, 96), 1);
});

test("上から入って最後まで動かした行は、項目のないグループの間にも入る", () => {
  const between = ungroupedSectionId(2);
  const sections = [
    {
      id: GROUP,
      top: 0,
      height: 44 + HEIGHT * 2,
      rows: [
        [9, 44],
        [1, 92],
      ],
    },
    { id: between, top: 140, height: 12, rows: [] },
    { id: sectionId(2), top: 152, height: 92, rows: [[2, 196]] },
  ];

  assert.equal(targetOf(sections, 9, 92), 1);
  assert.equal(targetOf(sections, 9, 104), between);
});
