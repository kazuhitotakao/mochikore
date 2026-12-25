import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RECENT_PURCHASES_MAX,
  recentPurchases,
  usualShopping,
  usualSections,
} from "../src/features/saved-items/usualShopping.ts";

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

// D-273：1回だけチェックした項目。at はチェックした日時
const once = (id, name, at, isChecked = true) => ({
  ...item(id, name, null, 1, isChecked),
  last_checked_at: at,
});

test("最近買ったものは、1回だけチェックした項目を前回のチェックが新しい順に並べる（D-273）", () => {
  const recent = recentPurchases([
    once(1, "バナナ", "2026-12-10T01:00:00Z"),
    item(2, "牛乳", null, 2),
    once(3, "ヨーグルト", "2026-12-20T01:00:00Z"),
    item(4, "新しい品", null, 0),
    once(5, "しょうゆ", "2026-12-15T01:00:00Z", false),
  ]);
  assert.deepEqual(
    recent.map((row) => row.name),
    ["ヨーグルト", "しょうゆ", "バナナ"],
  );
  // 今日のリストにある（チェックが外れている）項目も「追加済み」として残す
  assert.equal(recent[1].is_checked, false);
});

test("最近買ったものは20件まで。同じ日時ならリストの順のまま", () => {
  const items = Array.from({ length: 25 }, (_, index) =>
    once(index + 1, `品${index + 1}`, index < 3 ? day : before),
  );
  const recent = recentPurchases(items);
  assert.equal(recent.length, RECENT_PURCHASES_MAX);
  assert.deepEqual(
    recent.slice(0, 5).map((row) => row.name),
    ["品1", "品2", "品3", "品4", "品5"],
  );
});

test("2回目のチェックで、最近買ったものから定番へ移る", () => {
  const first = usualShopping([], [once(1, "バナナ", day)]);
  assert.deepEqual(
    [first.sections.length, first.recent.map((row) => row.name)],
    [0, ["バナナ"]],
  );
  const second = usualShopping([], [item(1, "バナナ", null, 2)]);
  assert.deepEqual(
    [second.sections[0].items.map((row) => row.name), second.recent],
    [["バナナ"], []],
  );
});

test("チェックした項目がなければ、定番も最近買ったものも空にする", () => {
  assert.deepEqual(
    usualShopping([group(1, "乳製品")], [item(1, "牛乳", 1, 0)]),
    {
      sections: [],
      recent: [],
    },
  );
});
