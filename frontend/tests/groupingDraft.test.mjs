import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  draftFrom,
  placeInDraft,
  rebaseDraft,
  sameDraft,
  withGroupMoved,
  withoutGroup,
} = await import("../src/features/grouping/draft.ts");
const { placeItems } =
  await import("../src/features/grouping/chipPlacement.ts");

const groups = [
  { id: 1, name: "食品" },
  { id: 2, name: "日用品" },
  { id: 3, name: "赤ちゃん用品" },
];
// [項目のID, グループのID, 未分類の置き場所（どのグループの上か）]
const stateOf = (items, list = groups) => ({
  groups: list,
  items: items.map(([id, group_id = null, above_group_id = null]) => ({
    id,
    group_id,
    above_group_id,
  })),
});
const ungrouped = (draft) =>
  draft.order.filter((id) => draft.assignment[id] === null);
const keys = (draft) => draft.groups.map((group) => group.key);

// 1 は食品の上、2 は食品の中、3 は日用品の上、4 はいちばん下
const base = draftFrom(stateOf([[1, null, 1], [2, 1], [3, null, 2], [4]]));

test("未分類の置き場所（D-295）を読み、保存では未分類の項目にだけ付ける", () => {
  assert.deepEqual(base.above, { 1: "g1", 3: "g2" });
  assert.deepEqual(placeInDraft(base, 1), {
    group_key: null,
    above_group_key: "g1",
  });
  assert.deepEqual(placeInDraft(base, 4), {
    group_key: null,
    above_group_key: null,
  });
  assert.deepEqual(placeInDraft(base, 2), { group_key: "g1" });
});

test("未分類の欄で動かすと、後ろの項目と同じ場所に入る", () => {
  const placed = placeItems(base, [4], null, [1, 3, 4], 0);
  assert.deepEqual(ungrouped(placed.draft), [4, 1, 3]);
  assert.equal(placed.draft.above[4], "g1");
});

test("元の位置で離したら、欄の最後でも何も変えない", () => {
  assert.equal(placeItems(base, [4], null, [1, 3, 4], "end"), null);
});

test("グループから未分類の欄の最後へ出した項目は、いちばん下に置く", () => {
  const start = draftFrom(
    stateOf([
      [1, null, 1],
      [2, 1],
    ]),
  );
  const placed = placeItems(start, [2], null, [1], "end");
  assert.equal(placed.draft.assignment[2], null);
  assert.equal(placed.draft.above[2], undefined);
  assert.deepEqual(ungrouped(placed.draft), [1, 2]);
});

test("グループへ入れたら、未分類の置き場所は消える", () => {
  const placed = placeItems(base, [1], "g2", [], "end");
  assert.equal(placed.draft.assignment[1], "g2");
  assert.deepEqual(placed.draft.above, { 3: "g2" });
});

test("丸を並べ替えても、未分類の項目は SC-07 の今の場所に残る", () => {
  const shown = ["g1", "g2", "g3"];
  // 食品を日用品の後ろへ：1・3 は日用品の上に並び、いちばん上のまま
  const down = withGroupMoved(base, shown, 0, 1);
  assert.deepEqual(keys(down), ["g2", "g1", "g3"]);
  assert.deepEqual(down.above, { 1: "g2", 3: "g2" });
  assert.deepEqual(ungrouped(down), [1, 3, 4]);

  // 赤ちゃん用品をいちばん前へ：いちばん上の 1 より下に入る
  const up = withGroupMoved(base, shown, 2, 0);
  assert.deepEqual(keys(up), ["g3", "g1", "g2"]);
  assert.deepEqual(up.above, { 1: "g3", 3: "g2" });
});

test("グループを消すと、上に置いた項目は次のグループの上に残る", () => {
  assert.deepEqual(withoutGroup(base, "g1").above, { 1: "g2", 3: "g2" });
  const last = withoutGroup(draftFrom(stateOf([[1, null, 3], [2]])), "g3");
  assert.deepEqual(last.above, {});
});

test("取り込み：自分が変えていなければ、最新の置き場所に合わせる", () => {
  const latest = draftFrom(stateOf([[1, null, 2], [2, 1], [3, null, 2], [4]]));
  assert.ok(sameDraft(rebaseDraft(base, base, latest), latest));
});

test("取り込み：自分が動かした項目は自分の場所に残し、消えたグループの上なら次のグループの上にする", () => {
  const mine = placeItems(base, [4], null, [1, 3, 4], 0).draft;
  const latest = draftFrom(
    stateOf(
      [[1, null, 2], [2], [3, null, 2], [4], [5, null, 2]],
      groups.slice(1),
    ),
  );
  const merged = rebaseDraft(mine, base, latest);
  assert.deepEqual(keys(merged), ["g2", "g3"]);
  // 4 は自分が食品の上に置いた項目。食品をほかの人が消したので日用品の上になる。5 はほかの人が足した項目
  assert.deepEqual(merged.above, { 1: "g2", 3: "g2", 4: "g2", 5: "g2" });
  assert.equal(merged.assignment[2], null);
});
