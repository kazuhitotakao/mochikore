import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  arrangeUngrouped,
  listSections,
  moveGroupBlock,
  withGroupsReleased,
  withItemTurnedIntoGroup,
  withShownPlaces,
} = await import("../src/features/lists/ungroupedPlacement.ts");
const { moveItemTo, withNeighborPlace } =
  await import("../src/features/lists/itemOrder.ts");
const { listToText } = await import("../src/features/lists/listText.ts");

const food = { id: 1, name: "食品" };
const daily = { id: 2, name: "日用品" };
const baby = { id: 3, name: "赤ちゃん用品" };

// 名前だけで項目を作る。group はグループのID、above は未分類の置き場所（どのグループの上か）
const item = (id, { group = null, above = null, ...rest } = {}) => ({
  id,
  name: `項目${id}`,
  memo: null,
  is_checked: false,
  group_id: group,
  above_group_id: above,
  sort_order: id,
  ...rest,
});
const idsOf = (sections) =>
  sections.map(({ group, items }) => [
    group?.name ?? null,
    items.map(({ id }) => id),
  ]);
const placesOf = (items) =>
  Object.fromEntries(items.map((entry) => [entry.id, entry.above_group_id]));

// D-295：未分類の項目は、いちばん上・グループの間・いちばん下に置ける
test("未分類の項目を、グループの上・間・下に分けて並べる", () => {
  const items = [
    item(1, { above: 1 }),
    item(2, { group: 1 }),
    item(3, { above: 2 }),
    item(4, { group: 2 }),
    item(5),
  ];
  assert.deepEqual(idsOf(listSections([food, daily], items)), [
    [null, [1]],
    ["食品", [2]],
    [null, [3]],
    ["日用品", [4]],
    [null, [5]],
  ]);
});

test("すぐ下のグループが出ていなければ、次に出ているグループの上（なければいちばん下）に出す", () => {
  const items = [item(1, { above: 1 }), item(2, { above: 3 }), item(3)];
  const all = [food, daily, baby];
  assert.deepEqual(placesOf(withShownPlaces(all, [daily], items)), {
    1: 2,
    2: null,
    3: null,
  });
});

test("未分類の順番を、画面の上から下への順にそろえる（番号の集まりとグループの中は変えない）", () => {
  const items = [item(1), item(2, { group: 1 }), item(3, { above: 1 })];
  const arranged = arrangeUngrouped([food], items);
  assert.deepEqual(
    arranged.map(({ id, sort_order }) => [id, sort_order]),
    [
      [3, 1],
      [2, 2],
      [1, 3],
    ],
  );
  // 上に置いた項目がなければ、同じ配列をそのまま返す（描き直しを増やさない）
  const plain = [item(1), item(2)];
  assert.equal(arrangeUngrouped([food], plain), plain);
});

test("グループを消すと、上に置いた項目は次のグループの上に残る", () => {
  const items = [item(1, { above: 1 }), item(2, { above: 2 })];
  assert.deepEqual(
    placesOf(withGroupsReleased([food, daily], items, new Set([1]))),
    { 1: 2, 2: 2 },
  );
  assert.deepEqual(
    placesOf(withGroupsReleased([food, daily], items, new Set([1, 2]))),
    { 1: null, 2: null },
  );
});

test("グループの間の項目をグループにすると、前にあった項目だけが新しいグループの上に移る", () => {
  const items = [
    item(1, { above: 1 }),
    item(2, { above: 1 }),
    item(3, { above: 1 }),
  ];
  const converted = withItemTurnedIntoGroup(items, items[1], 9);
  assert.deepEqual(placesOf(converted), { 1: 9, 3: 1 });
});

test("見出しを動かしても、未分類の項目はその場に残る", () => {
  const groups = [food, daily];
  const items = [
    item(1, { above: 1 }),
    item(2, { group: 1 }),
    item(3, { group: 2 }),
  ];
  const blocks = [
    { above: true, groupId: 1 },
    { above: false, groupId: 1 },
    { above: false, groupId: 2 },
  ];
  // 日用品を食品の上へ：未分類はいちばん上のまま、置き場所は日用品の上に変わる
  const swapped = moveGroupBlock(groups, items, blocks, 2, 1);
  assert.deepEqual(idsOf(listSections(swapped.groups, swapped.items)), [
    [null, [1]],
    ["日用品", [3]],
    ["食品", [2]],
  ]);
  assert.deepEqual(placesOf(swapped.moved), { 1: 2 });

  // 日用品を未分類より上へ：置き場所（食品の上）は変わらない
  const top = moveGroupBlock(groups, items, blocks, 2, 0);
  assert.deepEqual(idsOf(listSections(top.groups, top.items)), [
    ["日用品", [3]],
    [null, [1]],
    ["食品", [2]],
  ]);
  assert.deepEqual(top.moved, []);

  // 食品だけを未分類より上へ：グループの順は変わらず、未分類が日用品の上になる
  const over = moveGroupBlock(groups, items, blocks, 1, 0);
  assert.deepEqual(idsOf(listSections(over.groups, over.items)), [
    ["食品", [2]],
    [null, [1]],
    ["日用品", [3]],
  ]);
  assert.deepEqual(placesOf(over.moved), { 1: 2 });

  // 最後のグループを未分類より上へ動かしたら、未分類はいちばん下になる
  const last = moveGroupBlock(
    [food],
    items.slice(0, 2),
    blocks.slice(0, 2),
    1,
    0,
  );
  assert.deepEqual(placesOf(last.moved), { 1: null });
});

test("項目を未分類の別の場所へ動かすと、置き場所と順番が変わる", () => {
  const items = [item(1, { group: 1 }), item(2), item(3, { above: 1 })];
  const place = { groupId: null, aboveGroupId: 1 };
  const moved = moveItemTo(
    items,
    2,
    place,
    (entry) => entry.above_group_id === 1,
    { id: 3, before: true },
  );
  assert.deepEqual(
    moved.map(({ id, above_group_id }) => [id, above_group_id]),
    [
      [1, null],
      [2, 1],
      [3, 1],
    ],
  );
});

test("間のグループが隠れて並んで見えている項目の間に置いたら、隣の項目の置き場所にそろえる", () => {
  // 食品は隠れていて、1（食品の上）と 2（日用品の上）が1つの場所に見えている
  const items = [
    item(1, { above: 1 }),
    item(3, { above: 2 }),
    item(2, { above: 1 }),
  ];
  const placed = withNeighborPlace(items, 3, (entry) => entry.id !== 3);
  assert.equal(placed[1].above_group_id, 1);
});

// D-160・D-161：貼り戻したときに直前のグループへ入らないよう、グループの後の未分類にだけ見出しを付ける
test("テキストでコピーも画面と同じ並びにし、グループの後の未分類にだけ見出しを付ける", () => {
  const source = {
    title: "買い物",
    groups: [food, daily],
    items: [
      item(1, { above: 1 }),
      item(2, { group: 1 }),
      item(3, { above: 2 }),
      item(4, { group: 2, is_checked: true }),
      item(5),
    ],
  };
  const options = {
    format: "bullets",
    includeChecked: true,
    includeMemo: true,
  };
  assert.equal(
    listToText(source, options),
    "買い物\n\n・項目1\n\n【食品】\n・項目2\n\n【未分類】\n・項目3\n\n【日用品】\n・項目4\n\n【未分類】\n・項目5",
  );
  // 間のグループに入れる項目がなければ、続く未分類は1つにまとめる
  assert.equal(
    listToText(source, { ...options, includeChecked: false }),
    "買い物\n\n・項目1\n\n【食品】\n・項目2\n\n【未分類】\n・項目3\n・項目5",
  );
});
