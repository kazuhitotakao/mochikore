import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { RECENT_PURCHASES_MAX, recentPurchases, usualShopping, usualSections } =
  await import("../src/features/saved-items/usualShopping.ts");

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
  const first = usualShopping([], [once(1, "バナナ", day)], "2026-12-18");
  assert.deepEqual(
    [first.sections.length, first.recent.map((row) => row.name)],
    [0, ["バナナ"]],
  );
  const second = usualShopping([], [item(1, "バナナ", null, 2)], "2026-12-18");
  assert.deepEqual(
    [second.sections[0].items.map((row) => row.name), second.recent],
    [["バナナ"], []],
  );
});

test("チェックした項目がなければ、定番も最近買ったものも空にする", () => {
  assert.deepEqual(
    usualShopping([group(1, "乳製品")], [item(1, "牛乳", 1, 0)], "2026-12-18"),
    {
      restock: [],
      sections: [],
      recent: [],
    },
  );
});

const { reuseNotice, seenCheckedAts, splitReturned } =
  await import("../src/features/saved-items/usualShopping.ts");

test("選んだときに見ていた前回のチェックを、送るIDと同じ順で添える（D-280）", () => {
  const selections = [
    { id: 1, lastCheckedAt: before, restock: true },
    { id: 2, lastCheckedAt: day, restock: false },
    { id: 3, lastCheckedAt: null, restock: false },
  ];
  // 選んだ後に外れた項目（2）は送らないので、日時も入れない
  assert.deepEqual(seenCheckedAts(selections, [3, 1]), [null, before]);
  assert.deepEqual(seenCheckedAts(selections, []), []);
});

test("保存の前に選んだ項目は、端末の時刻ではなく保存できた日時を送る（D-280）", async () => {
  const { rememberSavedCheck, savedCheckedAt } =
    await import("../src/features/lists/savedChecks.ts");
  const shown = "2026-12-25T03:00:02.345Z";
  const saved = "2026-12-25T03:00:05.000000Z";
  const selections = [
    { id: 11, lastCheckedAt: shown, restock: false },
    { id: 12, lastCheckedAt: shown, restock: false },
  ];
  // 保存できるまでは、そのまま
  assert.deepEqual(seenCheckedAts(selections, [11, 12]), [shown, shown]);
  rememberSavedCheck(11, shown, saved);
  // 同じ時刻に付けたほかの項目には当てない
  assert.deepEqual(seenCheckedAts(selections, [11, 12]), [saved, shown]);
  // API が返した日時は、そのまま
  assert.equal(savedCheckedAt(11, saved), saved);
  assert.equal(savedCheckedAt(11, before), before);
  assert.equal(savedCheckedAt(11, null), null);
  // 日時が変わらなかった保存（「元に戻す」など）・返らなかった日時は覚えない
  rememberSavedCheck(12, shown, shown);
  rememberSavedCheck(12, shown, null);
  assert.equal(savedCheckedAt(12, shown), shown);
  // 項目ごとに、最後の1組だけ
  rememberSavedCheck(
    11,
    "2026-12-25T04:00:00.000Z",
    "2026-12-25T04:00:01.000000Z",
  );
  assert.equal(savedCheckedAt(11, shown), shown);
});

test("戻した結果を、戻した項目と、買われていて戻さなかった項目に分ける（D-280）", () => {
  const screen = [
    item(1, "牛乳", null, 2),
    item(2, "卵", null, 2),
    item(3, "食パン", null, 2),
    item(4, "米", null, 2),
  ];
  const saved = [
    // 戻した
    { ...screen[0], is_checked: false },
    // 見た後に家族が買っていたので、Laravel がチェック済みのまま返した
    { ...screen[1], last_checked_at: "2026-12-25T03:00:00Z" },
    // 家族が先に戻していた（画面でも、もう外れている）
    { ...screen[2], is_checked: false },
  ];
  const { returned, bought } = splitReturned(
    [screen[0], screen[1], { ...screen[2], is_checked: false }, screen[3]],
    saved,
  );
  assert.deepEqual(
    [returned.map((row) => row.name), bought.map((row) => row.name)],
    [["牛乳"], ["卵"]],
  );
  // 名前は、画面の行のもの（保存中の編集を含む）を返す
  assert.equal(returned[0], screen[0]);
});

test("戻した結果の知らせは「追加しました」と書き、買われていた項目があるときに短い文で続ける（D-271・D-280・D-281）", () => {
  const milk = { name: "牛乳" };
  const egg = { name: "卵" };
  const rice = { name: "米" };
  assert.equal(reuseNotice([], []), "");
  // 買われていた項目がなければ、戻した項目だけ
  assert.equal(reuseNotice([egg], []), "「卵」を追加しました。");
  assert.equal(reuseNotice([egg, rice], []), "2件を追加しました。");
  // 一部が購入済み
  assert.equal(
    reuseNotice([egg, rice], [milk]),
    "2件を追加しました。牛乳は購入済みです。",
  );
  assert.equal(
    reuseNotice([egg], [milk]),
    "1件を追加しました。牛乳は購入済みです。",
  );
  // 複数が購入済み
  assert.equal(
    reuseNotice([egg, rice], [milk, milk, milk]),
    "2件を追加しました。ほか3件は購入済みです。",
  );
  // すべて購入済み
  assert.equal(
    reuseNotice([], [milk, egg]),
    "選んだ商品はすべて購入済みです。",
  );
  // 1件だけ選んで購入済み（追加欄の候補も同じ）
  assert.equal(reuseNotice([], [milk]), "牛乳は購入済みです。");
  // お気に入りなども一緒に足したときは、すべてとは言わない
  assert.equal(reuseNotice([], [milk, egg], 3), "2件は購入済みです。");
  assert.equal(reuseNotice([], [milk], 3), "牛乳は購入済みです。");
});

test("保存できなかったチェックの項目は、戻す対象から除く（D-280）", async () => {
  const {
    isFailedCheck,
    rememberFailedCheck,
    rememberSavedCheck,
    savedCheckedAt,
  } = await import("../src/features/lists/savedChecks.ts");
  const { withoutFailedChecks } =
    await import("../src/features/saved-items/usualShopping.ts");
  const shown = "2026-12-26T03:00:02.345Z";
  const selections = [
    { id: 21, lastCheckedAt: shown, restock: false },
    { id: 22, lastCheckedAt: shown, restock: false },
    { id: 23, lastCheckedAt: before, restock: true },
  ];
  // 保存の結果が分かるまでは、除かない
  assert.deepEqual(withoutFailedChecks(selections, [21, 22, 23]), [21, 22, 23]);
  rememberFailedCheck(21, shown);
  rememberSavedCheck(22, shown, "2026-12-26T03:00:05.000000Z");
  assert.deepEqual(withoutFailedChecks(selections, [21, 22, 23]), [22, 23]);
  assert.equal(isFailedCheck(21, shown), true);
  // 保存できなかった端末の時刻は、そのまま（Laravel の日時に直さない）
  assert.equal(savedCheckedAt(21, shown), shown);
  // API が返した日時・ほかの項目は、保存できなかったチェックではない
  assert.equal(isFailedCheck(21, before), false);
  assert.equal(isFailedCheck(23, before), false);
  rememberFailedCheck(23, null);
  assert.equal(isFailedCheck(23, null), false);
  // 付け直して保存できたら、新しいチェックに替わる
  const again = "2026-12-26T03:01:00.000Z";
  rememberSavedCheck(21, again, "2026-12-26T03:01:01.000000Z");
  assert.equal(isFailedCheck(21, again), false);
  assert.equal(isFailedCheck(21, shown), false);
});
