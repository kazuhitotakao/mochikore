import assert from "node:assert/strict";
import { test } from "node:test";

const { unsentGroupItems, unsentGroupItemsNotes } =
  await import("../src/features/lists/unsentGroupItems.ts");

// グループ1：見える1・隠れ1。グループ2：見える2・隠れ2。未分類：隠れ3
const items = [
  { id: 11, group_id: 1 },
  { id: 12, group_id: 1 },
  { id: 21, group_id: 2 },
  { id: 22, group_id: 2 },
  { id: 31, group_id: null },
];

test("D-259：グループで送らない項目は残る", () => {
  const kept = unsentGroupItems(items, [11], new Set([1]));
  assert.equal(kept, 1);
  assert.deepEqual(unsentGroupItemsNotes(kept), [
    "非表示の項目（1件）は残ります。",
  ]);
});

test("D-259：全部送るとき・グループの外の項目は数えない", () => {
  assert.equal(unsentGroupItems(items, [11, 12], new Set([1])), 0);
  assert.deepEqual(unsentGroupItemsNotes(0), []);
});

test("D-259：グループをいくつか選んだときは、残る数をまとめて出す", () => {
  const kept = unsentGroupItems(items, [11, 21], new Set([1, 2]));
  assert.deepEqual(unsentGroupItemsNotes(kept), [
    "非表示の項目（2件）は残ります。",
  ]);
});
