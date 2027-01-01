import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  dropGroup,
  groupOfItem,
  makeGroup,
  moveGroup,
  moveItem,
  removeItem,
  reorderItem,
} = await import("../src/features/lists/previewDraft.ts");
const {
  draftFromRows,
  groupFromItem,
  itemFromGroup,
  renameGroup,
  renameItem,
  toPastePayload,
} = await import("../src/features/lists/pasteDraft.ts");

const heading = (name, truncated = false) => ({
  kind: "group",
  name,
  truncated,
});
const line = (name, { truncated = false, checked = false } = {}) => ({
  kind: "item",
  name,
  truncated,
  checked,
});
// 番号は行の順：1 冷蔵 / 2 卵 / 3 牛乳 / 4 日用品 / 5 洗剤 / 6 未分類 / 7 電池 / 8 切手
const draft = draftFromRows([
  heading("冷蔵"),
  line("卵"),
  line("牛乳"),
  heading("日用品"),
  line("洗剤"),
  heading("未分類"),
  line("電池"),
  line("切手"),
]);
// 並びを「グループ：項目、項目」の形で読む。最後はグループに入れない項目
const shape = ({ groups, ungrouped }) => [
  ...groups.map(
    (group) => `${group.name}：${group.items.map((item) => item.name)}`,
  ),
  `${ungrouped.map((item) => item.name)}`,
];

test("グループが上、グループに入れない項目は下にまとめる（D-165）", () => {
  assert.deepEqual(shape(draft), [
    "冷蔵：卵,牛乳",
    "日用品：洗剤",
    "電池,切手",
  ]);
  assert.equal(groupOfItem(draft, 3), 1);
  assert.equal(groupOfItem(draft, 7), null);
  assert.equal(groupOfItem(draft, 99), undefined);
});

test("項目を、別のグループ・グループの外の決めた位置へ動かす", () => {
  assert.deepEqual(shape(moveItem(draft, 7, 1, 1)), [
    "冷蔵：卵,電池,牛乳",
    "日用品：洗剤",
    "切手",
  ]);
  // 位置が並びの外なら、いちばん端に入れる
  assert.deepEqual(shape(moveItem(draft, 2, 4, 9)), [
    "冷蔵：牛乳",
    "日用品：洗剤,卵",
    "電池,切手",
  ]);
  assert.deepEqual(shape(moveItem(draft, 5, null, 0)), [
    "冷蔵：卵,牛乳",
    "日用品：",
    "洗剤,電池,切手",
  ]);
  assert.equal(moveItem(draft, 99, 1, 0), draft);
});

test("同じ所の中の並べ替えと、グループごとの並べ替え", () => {
  assert.deepEqual(shape(reorderItem(draft, 3, 2))[0], "冷蔵：牛乳,卵");
  assert.deepEqual(shape(reorderItem(draft, 7, 8))[2], "切手,電池");
  // 別の所の項目どうしでは動かさない（移すのは moveItem）
  assert.deepEqual(shape(reorderItem(draft, 2, 7)), shape(draft));
  assert.deepEqual(shape(moveGroup(draft, 4, 1)), [
    "日用品：洗剤",
    "冷蔵：卵,牛乳",
    "電池,切手",
  ]);
  assert.equal(moveGroup(draft, 4, 99), draft);
});

test("「グループにする」は、その項目の名前で空のグループを作る（D-167）", () => {
  // グループの中から作ったら、そのグループのすぐ下
  assert.deepEqual(shape(makeGroup(draft, 2, groupFromItem)), [
    "冷蔵：牛乳",
    "卵：",
    "日用品：洗剤",
    "電池,切手",
  ]);
  // グループの外から作ったら、グループの最後
  const made = makeGroup(draft, 8, groupFromItem);
  assert.deepEqual(shape(made), [
    "冷蔵：卵,牛乳",
    "日用品：洗剤",
    "切手：",
    "電池",
  ]);
  // 番号は項目のものを引き継ぐ
  assert.equal(made.groups.at(-1).id, 8);
});

test("同じ名前のグループがある・「未分類」の項目は、グループにしない（V-14）", () => {
  for (const name of ["冷蔵", "未分類"]) {
    const renamed = renameItem(draft, 7, name);
    assert.equal(makeGroup(renamed, 7, groupFromItem), renamed);
  }
});

test("見出しは、中の項目と一緒に最後へ並ぶ項目にするか、中の項目ごと削除する（D-165・D-168）", () => {
  assert.deepEqual(shape(dropGroup(draft, 1, itemFromGroup)), [
    "日用品：洗剤",
    "電池,切手,冷蔵,卵,牛乳",
  ]);
  assert.deepEqual(shape(dropGroup(draft, 1, null)), [
    "日用品：洗剤",
    "電池,切手",
  ]);
  assert.equal(dropGroup(draft, 99, null), draft);
});

test("項目を1件消しても、ほかは動かない", () => {
  assert.deepEqual(shape(removeItem(draft, 2)), [
    "冷蔵：牛乳",
    "日用品：洗剤",
    "電池,切手",
  ]);
  assert.deepEqual(shape(removeItem(draft, 7))[2], "切手");
});

test("貼り付け：名前を直すと、100文字で切った印が消える（D-143）", () => {
  const long = draftFromRows([
    heading("長い見出し", true),
    line("長い項目", { truncated: true }),
  ]);
  assert.equal(renameGroup(long, 1, "見出し").groups[0].truncated, false);
  const renamed = renameItem(long, 2, "項目");
  assert.equal(renamed.groups[0].items[0].truncated, false);
  // ほかの行の印は残る
  assert.equal(renamed.groups[0].truncated, true);
});

test("貼り付け：見出しと項目を入れ替えても、切った印は残り、チェックは引き継がない", () => {
  const checked = draftFromRows([
    line("長い項目", { truncated: true, checked: true }),
  ]);
  const made = makeGroup(checked, 1, groupFromItem);
  assert.deepEqual(made.groups, [
    { id: 1, name: "長い項目", truncated: true, items: [] },
  ]);
  assert.deepEqual(dropGroup(made, 1, itemFromGroup).ungrouped, [
    { id: 1, name: "長い項目", truncated: true, checked: false },
  ]);
});

test("貼り付け：チェック済みの印は、選んだときだけ送る（D-163）", () => {
  const checked = draftFromRows([
    heading("冷蔵"),
    line("卵", { checked: true }),
    heading("未分類"),
    line("電池"),
  ]);
  const payload = (is_checked) => ({
    items: [{ name: "電池", is_checked: false }],
    groups: [{ name: "冷蔵", items: [{ name: "卵", is_checked }] }],
  });
  assert.deepEqual(toPastePayload(checked, true), payload(true));
  assert.deepEqual(toPastePayload(checked, false), payload(false));
});
