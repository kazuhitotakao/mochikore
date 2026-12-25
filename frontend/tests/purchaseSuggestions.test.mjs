import assert from "node:assert/strict";
import { test } from "node:test";
import {
  purchaseKey,
  purchaseSuggestions,
} from "../src/features/lists/purchaseSuggestions.ts";

const group = (id, name) => ({
  id,
  name,
  sort_order: id,
  check_mode: "normal",
  is_checked: false,
  is_private: false,
  is_hidden: false,
});
// checkedAt：最後にチェックした日時（null なら一度もチェックしていない）
const item = (id, name, { groupId = null, checked = true, at } = {}) => ({
  id,
  name,
  memo: null,
  group_id: groupId,
  sort_order: id,
  is_checked: checked,
  is_hidden: false,
  last_checked_at:
    at === undefined ? (checked ? "2026-12-20T01:00:00Z" : null) : at,
  previous_checked_at: null,
});
const names = (rows) => rows.map((row) => row.item.name);

test("全角半角・大文字小文字・ひらがなカタカナの違いをなくして比べる（D-277）", () => {
  assert.equal(purchaseKey("　ＭＩＬＫ　"), "milk");
  assert.equal(purchaseKey("ﾊﾞﾅﾅ"), purchaseKey("ばなな"));
  assert.equal(purchaseKey("バナナ"), "ばなな");
  assert.equal(purchaseKey("ヴィネガー"), purchaseKey("ゔぃねがー"));
});

test("名前の一部が合う項目を出し、同じ名前・前から合う・途中に含むの順に並べる", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "低脂肪牛乳"),
      item(2, "牛乳パン"),
      item(3, "牛乳"),
      item(4, "たまご"),
    ],
    "牛乳",
  );
  assert.deepEqual(names(rows), ["牛乳", "牛乳パン", "低脂肪牛乳"]);
});

test("候補は3件まで。同じ合い方なら、前回のチェックが新しい順", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "りんごA", { at: "2026-12-01T01:00:00Z" }),
      item(2, "りんごB", { at: "2026-12-10T01:00:00Z" }),
      item(3, "りんごC", { at: "2026-12-05T01:00:00Z" }),
      item(4, "りんごD", { at: "2026-12-20T01:00:00Z" }),
    ],
    "りんご",
  );
  assert.deepEqual(names(rows), ["りんごD", "りんごB", "りんごC"]);
});

test("ひらがなで打っても、カタカナ・半角の名前に合う", () => {
  const rows = purchaseSuggestions(
    [],
    [item(1, "バナナ"), item(2, "ﾊﾞﾅﾅチップ"), item(3, "ＢＡＮＡＮＡ")],
    "ばなな",
  );
  assert.deepEqual(names(rows), ["バナナ", "ﾊﾞﾅﾅチップ"]);
  assert.deepEqual(
    names(purchaseSuggestions([], [item(3, "ＢＡＮＡＮＡ")], "banana")),
    ["ＢＡＮＡＮＡ"],
  );
});

test("チェックが外れている項目は「追加済み」として、戻せる項目の後に出す", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "牛乳", { checked: false, at: "2026-12-24T01:00:00Z" }),
      item(2, "牛乳", { at: "2026-12-01T01:00:00Z" }),
      item(3, "牛乳ゼリー"),
    ],
    "牛乳",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.added]),
    [
      [2, false],
      [1, true],
      [3, false],
    ],
  );
});

test("一度もチェックしていない項目も、同じ名前なら「追加済み」として出す", () => {
  const rows = purchaseSuggestions(
    [],
    [item(1, "にんじん", { checked: false })],
    "にんじん",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.name, row.added]),
    [["にんじん", true]],
  );
});

test("同じ名前の項目は、グループの名前で見分けられる", () => {
  const rows = purchaseSuggestions(
    [group(1, "朝ごはん"), group(2, "おやつ")],
    [
      item(1, "パン", { groupId: 1 }),
      item(2, "パン", { groupId: 2 }),
      item(3, "パン"),
    ],
    "パン",
  );
  assert.deepEqual(
    rows.map((row) => row.groupName),
    ["朝ごはん", "おやつ", null],
  );
});

test("何も打っていない・空白だけのときは候補を出さない", () => {
  const items = [item(1, "牛乳")];
  assert.deepEqual(purchaseSuggestions([], items, ""), []);
  assert.deepEqual(purchaseSuggestions([], items, " 　"), []);
});
