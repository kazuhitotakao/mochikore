import assert from "node:assert/strict";
import { test } from "node:test";
import { usualSections } from "../src/features/saved-items/usualShopping.ts";

const group = (id, name) => ({
  id,
  name,
  sort_order: id,
  check_mode: "normal",
  is_checked: false,
  is_private: false,
  is_hidden: false,
});
const day = "2026-12-18T01:00:00Z";
const before = "2026-12-11T01:00:00Z";
// times：チェックした回数（0回・1回・2回以上）。2回以上なら、1つ前のチェックの日時も入る
const item = (id, name, groupId, times, isChecked = true) => ({
  id,
  name,
  memo: null,
  group_id: groupId,
  sort_order: id,
  is_checked: isChecked,
  is_hidden: false,
  last_checked_at: times >= 1 ? day : null,
  previous_checked_at: times >= 2 ? before : null,
});

test("2回以上チェックした項目だけを、グループの順・未分類は最後に並べる（D-270）", () => {
  const sections = usualSections(
    [group(2, "野菜"), group(1, "乳製品")],
    [
      item(1, "豆腐", null, 2),
      item(2, "牛乳", 1, 2),
      item(3, "にんじん", 2, 3),
      item(4, "新しい品", 2, 0),
      item(5, "卵", 1, 2),
      item(6, "1回だけの品", 1, 1),
    ],
  );
  assert.deepEqual(
    sections.map((section) => [
      section.name,
      section.items.map((row) => row.name),
    ]),
    [
      ["野菜", ["にんじん"]],
      ["乳製品", ["牛乳", "卵"]],
      [null, ["豆腐"]],
    ],
  );
});

test("今日のリストにある（チェックが外れている）項目も「追加済み」として残す", () => {
  const sections = usualSections([], [item(1, "牛乳", null, 2, false)]);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].items[0].is_checked, false);
});

test("2回以上チェックした項目がなければ、空にする（見出しも出さない）", () => {
  assert.deepEqual(
    usualSections(
      [group(1, "乳製品")],
      [item(1, "牛乳", 1, 0), item(2, "卵", 1, 1)],
    ),
    [],
  );
});
