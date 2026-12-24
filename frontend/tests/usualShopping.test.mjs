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
const item = (id, name, groupId, lastCheckedAt, isChecked = true) => ({
  id,
  name,
  memo: null,
  group_id: groupId,
  sort_order: id,
  is_checked: isChecked,
  is_hidden: false,
  last_checked_at: lastCheckedAt,
});
const day = "2026-12-18T01:00:00Z";

test("一度でもチェックした項目だけを、グループの順・未分類は最後に並べる（D-270）", () => {
  const sections = usualSections(
    [group(2, "野菜"), group(1, "乳製品")],
    [
      item(1, "豆腐", null, day),
      item(2, "牛乳", 1, day),
      item(3, "にんじん", 2, day),
      item(4, "新しい品", 2, null),
      item(5, "卵", 1, day),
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
  const sections = usualSections([], [item(1, "牛乳", null, day, false)]);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].items[0].is_checked, false);
});

test("チェックしたことのある項目がなければ、空にする（見出しも出さない）", () => {
  assert.deepEqual(
    usualSections([group(1, "乳製品")], [item(1, "牛乳", 1, null)]),
    [],
  );
});
