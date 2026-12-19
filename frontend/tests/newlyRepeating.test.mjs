import assert from "node:assert/strict";
import { test } from "node:test";
import { countNewlyRepeating } from "../src/features/lists/newlyRepeating.ts";

const items = [
  { id: 1, is_repeating: true },
  { id: 2, is_repeating: false },
  { id: 3, is_repeating: false },
  // 別のグループの通常の項目（API-90 の返す ID に入らない）
  { id: 4, is_repeating: false },
];

test("もう繰り返し利用だった項目は数えない（D-246）", () => {
  assert.equal(countNewlyRepeating(items, new Set([1, 2, 3])), 2);
});

test("全項目が通常なら、返った ID の数と同じ", () => {
  assert.equal(countNewlyRepeating(items, new Set([2, 3])), 2);
});

test("新しく変わった項目がなければ 0", () => {
  assert.equal(countNewlyRepeating(items, new Set([1])), 0);
  assert.equal(countNewlyRepeating(items, new Set()), 0);
});

test("画面にまだない項目の ID は数えない", () => {
  assert.equal(countNewlyRepeating(items, new Set([2, 99])), 1);
});
