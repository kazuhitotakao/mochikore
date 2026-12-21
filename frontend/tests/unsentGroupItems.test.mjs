import assert from "node:assert/strict";
import { test } from "node:test";

const { unsentGroupItems, unsentGroupItemsNotes } =
  await import("../src/features/lists/unsentGroupItems.ts");

// 表G（みんなで共有）：見える1・隠れ1。自G（自分だけ）：見える2・隠れ2。未分類：隠れ3
const groups = [
  { id: 1, is_private: false },
  { id: 2, is_private: true },
];
const items = [
  { id: 11, group_id: 1 },
  { id: 12, group_id: 1 },
  { id: 21, group_id: 2 },
  { id: 22, group_id: 2 },
  { id: 31, group_id: null },
];

test("D-259：みんなで共有のグループで送らない項目は残る", () => {
  const counts = unsentGroupItems(items, groups, [11], new Set([1]));
  assert.deepEqual(counts, { kept: 1, deleted: 0 });
  assert.deepEqual(unsentGroupItemsNotes(counts), [
    "非表示の項目（1件）は残ります。",
  ]);
});

test("D-259：「自分だけ」のグループで送らない項目は一緒に消える（D-236）", () => {
  const counts = unsentGroupItems(items, groups, [21], new Set([2]));
  assert.deepEqual(counts, { kept: 0, deleted: 1 });
  assert.deepEqual(unsentGroupItemsNotes(counts), [
    "非表示の項目（1件）も削除されます。",
  ]);
});

test("D-259：全部送るとき・グループの外の項目は数えない", () => {
  assert.deepEqual(unsentGroupItems(items, groups, [11, 12], new Set([1])), {
    kept: 0,
    deleted: 0,
  });
  assert.deepEqual(unsentGroupItemsNotes({ kept: 0, deleted: 0 }), []);
});

test("D-259：両方を選んだときは、消える文・残る文の順に出す", () => {
  const counts = unsentGroupItems(items, groups, [11, 21], new Set([1, 2]));
  assert.deepEqual(unsentGroupItemsNotes(counts), [
    "非表示の項目（1件）も削除されます。",
    "非表示の項目（1件）は残ります。",
  ]);
});
