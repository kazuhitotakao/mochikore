import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { gatherSame, mergeSameItems, sameItemKey, sameLabelKey, sameNameKey } =
  await import("../src/features/lists/sameItems.ts");

const item = (id, name, memo = null, groupId = null, at = null) => ({
  id,
  name,
  memo,
  group_id: groupId,
  last_checked_at: at,
  is_hidden: false,
});

test("同じ項目かは、グループ・名前・メモの全体で比べる（D-284）", () => {
  const milk = item(1, "牛乳", "1リットル", 1);
  assert.equal(sameItemKey(milk), sameItemKey(item(2, "牛乳", "1リットル", 1)));
  // 表記の違い（全角半角・大文字小文字・ひらがなカタカナ・前後の空白）は同じにする
  assert.equal(sameItemKey(milk), sameItemKey(item(2, " 牛乳　", "１ﾘｯﾄﾙ", 1)));
  assert.equal(
    sameItemKey(item(1, "ポカリ", "500ML")),
    sameItemKey(item(2, "ぽかり", "500ml")),
  );
  // メモが違う・片方だけメモがある・グループが違う・名前の一部だけが合うものは別
  for (const other of [
    item(2, "牛乳", "低脂肪", 1),
    item(2, "牛乳", null, 1),
    item(2, "牛乳", "1リットル", 2),
    item(2, "牛乳", "1リットル", null),
    item(2, "低脂肪牛乳", "1リットル", 1),
    item(2, "牛乳", "1リットル 2本", 1),
  ]) {
    assert.notEqual(sameItemKey(milk), sameItemKey(other));
  }
  // メモがない同士・空のメモは同じ
  assert.equal(sameItemKey(item(1, "卵")), sameItemKey(item(2, "卵", " ")));
});

test("名前とメモの区切りを取り違えない", () => {
  assert.notEqual(
    sameItemKey(item(1, "a", "b\nc")),
    sameItemKey(item(2, "a\nb", "c")),
  );
  assert.notEqual(
    sameLabelKey(item(1, 'a","b', "")),
    sameLabelKey(item(2, "a", "b")),
  );
});

test("隣に寄せる鍵はグループと名前、グループ名を添える鍵は名前とメモ（D-284）", () => {
  assert.equal(
    sameNameKey(item(1, "牛乳", "低脂肪", 1)),
    sameNameKey(item(2, "牛乳", null, 1)),
  );
  assert.notEqual(
    sameNameKey(item(1, "牛乳", null, 1)),
    sameNameKey(item(2, "牛乳")),
  );
  assert.equal(
    sameLabelKey(item(1, "おむつ", "M", 1)),
    sameLabelKey(item(2, "おむつ", "m", null)),
  );
  assert.notEqual(
    sameLabelKey(item(1, "おむつ", "M")),
    sameLabelKey(item(2, "おむつ", "L")),
  );
});

test("同じ鍵の行を最初に出た位置へ寄せ、ほかの順は変えない", () => {
  assert.deepEqual(
    gatherSame(["a1", "b1", "a2", "c1", "b2", "a3"], (row) => row[0]),
    ["a1", "a2", "a3", "b1", "b2", "c1"],
  );
  assert.deepEqual(
    gatherSame([], (row) => row),
    [],
  );
});

test("同じ項目は最後にチェックした1つを、最初に出た位置に出す。渡した項目は変えない", () => {
  const first = item(1, "牛乳", null, null, "2026-12-01T01:00:00Z");
  const egg = item(2, "卵", null, null, "2026-12-05T01:00:00Z");
  const newest = item(3, "牛乳", null, null, "2026-12-10T01:00:00Z");
  const never = item(4, "牛乳");
  const items = [first, egg, newest, never];
  assert.deepEqual(mergeSameItems(items), [newest, egg]);
  assert.deepEqual(items, [first, egg, newest, never]);
  // 同じ日時なら、先に並ぶほう
  const tie = item(5, "牛乳", null, null, "2026-12-10T01:00:00Z");
  assert.deepEqual(mergeSameItems([newest, tie]), [newest]);
  assert.deepEqual(mergeSameItems([tie, newest]), [tie]);
});

test("見えている項目と非表示にした項目が同じなら、見えている項目を出す。どれも非表示なら最後にチェックした1つ（D-285）", () => {
  const shown = item(1, "牛乳", null, null, "2026-12-01T01:00:00Z");
  const hidden = {
    ...item(2, "牛乳", null, null, "2026-12-10T01:00:00Z"),
    is_hidden: true,
  };
  const olderHidden = {
    ...item(3, "牛乳", null, null, "2026-12-05T01:00:00Z"),
    is_hidden: true,
  };
  assert.deepEqual(mergeSameItems([shown, hidden]), [shown]);
  assert.deepEqual(mergeSameItems([hidden, shown]), [shown]);
  assert.deepEqual(mergeSameItems([olderHidden, hidden]), [hidden]);
  // 見えている項目どうしは、最後にチェックした1つ
  const newerShown = item(4, "牛乳", null, null, "2026-12-03T01:00:00Z");
  assert.deepEqual(mergeSameItems([shown, hidden, newerShown]), [newerShown]);
});
