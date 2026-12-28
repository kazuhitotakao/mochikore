import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { hiddenToReturn, purchaseSuggestions } =
  await import("../src/features/lists/purchaseSuggestions.ts");
const { purchaseKey } = await import("../src/features/lists/sameItems.ts");

const group = (id, name) => ({
  id,
  name,
  sort_order: id,
  check_mode: "normal",
  is_checked: false,
  is_hidden: false,
});
// checkedAt：最後にチェックした日時（null なら一度もチェックしていない）
const item = (
  id,
  name,
  { groupId = null, checked = true, at, memo = null } = {},
) => ({
  id,
  name,
  memo,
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
      // メモが違うので、別の項目
      item(2, "牛乳", { at: "2026-12-01T01:00:00Z", memo: "低脂肪" }),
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

// D-284：同じ名前の項目の見分け方・まとめ方
test("名前もメモも同じ・同じグループの項目は、最後にチェックした1行にまとめる（D-284）", () => {
  const rows = purchaseSuggestions(
    [group(1, "食品")],
    [
      item(1, "牛乳", {
        groupId: 1,
        memo: "1リットル",
        at: "2026-12-01T01:00:00Z",
      }),
      item(2, "牛乳", {
        groupId: 1,
        memo: "1リットル",
        at: "2026-12-20T01:00:00Z",
      }),
      item(3, "牛乳", {
        groupId: 1,
        memo: "１リットル ",
        at: "2026-12-10T01:00:00Z",
      }),
    ],
    "牛乳",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.added]),
    [[2, false]],
  );
});

test("メモが違う・片方だけメモがある・グループが違う項目は、別の行にする（D-284）", () => {
  const rows = purchaseSuggestions(
    [group(1, "食品"), group(2, "保育園用品")],
    [
      item(1, "牛乳", {
        groupId: 1,
        memo: "1リットル",
        at: "2026-12-04T01:00:00Z",
      }),
      item(2, "牛乳", {
        groupId: 1,
        memo: "低脂肪",
        at: "2026-12-03T01:00:00Z",
      }),
      item(3, "牛乳", { groupId: 1, at: "2026-12-02T01:00:00Z" }),
      item(4, "牛乳", {
        groupId: 2,
        memo: "1リットル",
        at: "2026-12-01T01:00:00Z",
      }),
    ],
    "牛乳",
  );
  // 3件まで。新しい順
  assert.deepEqual(
    rows.map((row) => [row.item.memo, row.groupName]),
    [
      ["1リットル", "食品"],
      ["低脂肪", "食品"],
      [null, "食品"],
    ],
  );
});

test("まとめた項目のどれかが今日のリストにあれば「追加済み」にして、押せなくする（D-284）", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "食パン", { memo: "6枚切り", at: "2026-12-20T01:00:00Z" }),
      // 足したばかりで、まだチェックしたことがない同じ項目
      item(2, "食パン", { memo: "6枚切り", checked: false }),
      // メモが違う項目は、今日のリストにない
      item(3, "食パン", { memo: "8枚切り", at: "2026-12-10T01:00:00Z" }),
    ],
    "食パン",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.added]),
    [
      [3, false],
      [1, true],
    ],
  );
});

test("一部だけ合う名前は、同じ項目としてまとめない（D-284）", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "牛乳", { at: "2026-12-20T01:00:00Z" }),
      item(2, "低脂肪牛乳", { at: "2026-12-21T01:00:00Z" }),
      item(3, "コーヒー牛乳", { at: "2026-12-22T01:00:00Z" }),
    ],
    "牛乳",
  );
  assert.deepEqual(names(rows), ["牛乳", "コーヒー牛乳", "低脂肪牛乳"]);
});

test("同じ合い方の中で、同じ名前の項目を隣に寄せる（D-284）", () => {
  const rows = purchaseSuggestions(
    [],
    [
      item(1, "おしりふき シート", {
        memo: "自宅用",
        at: "2026-12-22T01:00:00Z",
      }),
      item(2, "おしりナップ", { at: "2026-12-21T01:00:00Z" }),
      item(3, "おしりふき シート", {
        memo: "保育園用",
        at: "2026-12-20T01:00:00Z",
      }),
    ],
    "おしり",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.name, row.item.memo]),
    [
      ["おしりふき シート", "自宅用"],
      ["おしりふき シート", "保育園用"],
      ["おしりナップ", null],
    ],
  );
});

test("隠した項目は、チェックが外れていても「追加済み」にせず、戻せる候補として出す（D-285）", () => {
  const rows = purchaseSuggestions(
    [],
    [
      // 一度もチェックしていない隠した項目も、名前が合えば出す
      { ...item(1, "片栗粉", { checked: false }), is_hidden: true },
      {
        ...item(2, "片栗粉", { memo: "大袋", at: "2026-12-10T01:00:00Z" }),
        is_hidden: true,
      },
      item(3, "片栗粉", { memo: "小袋", checked: false }),
    ],
    "片栗粉",
  );
  assert.deepEqual(
    rows.map((row) => [row.item.id, row.item.is_hidden, row.added]),
    [
      [2, true, false],
      [1, true, false],
      [3, false, true],
    ],
  );
});

test("見えている項目と隠した項目が同じなら、見えている項目を候補に出す（D-285）", () => {
  const shown = item(1, "バター", { at: "2026-12-01T01:00:00Z" });
  const hidden = {
    ...item(2, "バター", { at: "2026-12-20T01:00:00Z" }),
    is_hidden: true,
  };
  const rows = (...items) =>
    purchaseSuggestions([], items, "バター").map((row) => [
      row.item.id,
      row.added,
    ]);
  assert.deepEqual(rows(shown, hidden), [[1, false]]);
  // 見えているほうが今日のリストにあれば「追加済み」
  assert.deepEqual(rows({ ...shown, is_checked: false }, hidden), [[1, true]]);
  // 隠したほうだけチェックが外れていても、今日のリストにはない
  assert.deepEqual(rows(shown, { ...hidden, is_checked: false }), [[1, false]]);
  // どちらも隠れているなら、最後にチェックしたほう
  assert.deepEqual(rows({ ...shown, is_hidden: true }, hidden), [[2, false]]);
});

test("くり返し使うリストでなければ、隠した項目だけを候補にする（D-290）", () => {
  const hidden = (...args) => ({ ...item(...args), is_hidden: true });
  const ids = (items) => hiddenToReturn(items).map((row) => row.id);
  assert.deepEqual(
    ids([
      item(1, "歯ブラシ"),
      item(2, "歯みがき粉", { checked: false }),
      hidden(3, "歯ブラシケース"),
      hidden(4, "歯間ブラシ", { checked: false }),
    ]),
    [3, 4],
  );
  // 見分けのつかない同じ項目が今日のリストにあれば、二重に並べない
  assert.deepEqual(
    ids([item(1, "タオル", { checked: false }), hidden(2, "たおる")]),
    [],
  );
  // メモが違えば別の項目。見えているほうがチェック済みなら、今日のリストにはない
  assert.deepEqual(
    ids([
      item(1, "タオル", { checked: false, memo: "大" }),
      hidden(2, "タオル", { memo: "小" }),
      item(3, "水着"),
      hidden(4, "水着"),
    ]),
    [2, 4],
  );
});

test("隠したグループの中の項目も、グループの名前を添えて候補に出す。設定がオフのリストでも同じ（D-293）", async () => {
  const { reusableItems } =
    await import("../src/features/lists/shownContents.ts");
  const groups = [
    { id: 1, name: "赤ちゃん用品", is_hidden: true },
    { id: 2, name: "自宅用", is_hidden: false },
  ];
  const items = reusableItems(groups, [
    { ...item(1, "おしりふき", { memo: "厚手" }), group_id: 1 },
    { ...item(2, "おしりふき", { checked: false }), group_id: 1 },
    { ...item(3, "おしりふき"), group_id: 2 },
  ]);
  const rows = (candidates) =>
    purchaseSuggestions(groups, candidates, "おしり").map((row) => [
      row.item.id,
      row.groupName,
      row.item.is_hidden,
      row.added,
    ]);
  const hiddenRows = [
    [1, "赤ちゃん用品", true, false],
    [2, "赤ちゃん用品", true, false],
  ];
  assert.deepEqual(
    rows(items).sort((a, b) => a[0] - b[0]),
    [...hiddenRows, [3, "自宅用", false, false]],
  );
  assert.deepEqual(
    rows(hiddenToReturn(items)).sort((a, b) => a[0] - b[0]),
    hiddenRows,
  );
});
