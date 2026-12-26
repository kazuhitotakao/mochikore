import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { isRestockTime, purchaseIntervalLabel, restockCandidates, RESTOCK_MAX } =
  await import("../src/features/lists/restock.ts");
const { usualShopping, selectedUsualIds } =
  await import("../src/features/saved-items/usualShopping.ts");

const TODAY = "2026-12-25";
const daysAgo = (days) =>
  new Date(Date.UTC(2026, 11, 25 - days, 3)).toISOString();
let nextId = 1;
// 前回が days 日前・普段の間隔が interval 日の、チェック済みの項目
const bought = (name, days, interval, extra = {}) => ({
  id: nextId++,
  name,
  memo: null,
  group_id: null,
  sort_order: nextId,
  is_checked: true,
  is_hidden: false,
  last_checked_at: daysAgo(days),
  previous_checked_at: daysAgo(days + 7),
  purchase_interval_days: interval,
  ...extra,
});
const group = (id, name) => ({
  id,
  name,
  sort_order: id,
  check_mode: "normal",
  is_checked: false,
  is_private: false,
  is_hidden: false,
});
const names = (items) => items.map((item) => item.name);
const candidates = (...items) => names(restockCandidates(items, TODAY));

test("普段の間隔の80%（切り上げ）から2倍の日まで出す（D-278）", () => {
  for (const [interval, first, last] of [
    [1, 1, 2],
    [3.5, 3, 7],
    [4, 4, 8],
    [4.5, 4, 9],
    [5, 4, 10],
    [7, 6, 14],
    [14, 12, 28],
    [30, 24, 60],
    [32.5, 26, 65],
    [35, 28, 70],
    [45, 36, 90],
  ]) {
    const shown = Array.from({ length: last + 5 }, (_, days) => days).filter(
      (days) => isRestockTime(days, interval),
    );
    assert.deepEqual(
      [shown[0], shown.at(-1), shown.length],
      [first, last, last - first + 1],
      `${interval}日ごと`,
    );
  }
});

test("間隔は四捨五入した日数で出し、週や月に直さない", () => {
  assert.equal(purchaseIntervalLabel(4), "約4日ごと");
  assert.equal(purchaseIntervalLabel(3.5), "約4日ごと");
  assert.equal(purchaseIntervalLabel(32.5), "約33日ごと");
  assert.equal(purchaseIntervalLabel(30), "約30日ごと");
});

test("時期でない・間隔がない・今のリストにある・買ったことがない項目は出さない", () => {
  assert.deepEqual(
    candidates(
      bought("早い", 3, 4),
      bought("ちょうど", 4, 4),
      bought("過ぎた", 9, 4),
      bought("間隔なし", 4, null),
      bought("返されていない", 4, undefined),
      bought("リストにある", 4, 4, { is_checked: false }),
      bought("日時なし", 4, 4, { last_checked_at: null }),
    ),
    ["ちょうど"],
  );
});

test("普段の間隔に対して日数がたった割合の大きい順。同じならリストの順", () => {
  assert.deepEqual(
    candidates(
      bought("洗剤", 30, 30),
      bought("牛乳", 6, 4),
      bought("卵", 7, 7),
      bought("食パン", 7, 3.5),
      bought("米", 14, 14),
    ),
    ["食パン", "牛乳", "洗剤", "卵", "米"],
  );
});

test("同じ名前は最後に買った1つだけで決め、履歴は合算しない", () => {
  // 最後に買ったほうが時期でなければ、前に買ったほうも出さない
  assert.deepEqual(candidates(bought("牛乳", 6, 4), bought("牛乳", 1, 4)), []);
  // 最後に買ったほうの間隔が計算できなければ出さない
  assert.deepEqual(
    candidates(bought("牛乳", 6, 4), bought("牛乳", 2, null)),
    [],
  );
  const older = bought("牛乳", 7, 4);
  const newer = bought("牛乳", 5, 4);
  assert.deepEqual(restockCandidates([older, newer], TODAY), [newer]);
});

test("同じ名前の項目が今のリストにあれば出さない。一部だけ合うものは別の項目", () => {
  const listed = (name) =>
    bought(name, 0, null, { is_checked: false, last_checked_at: null });
  // 全角と半角・大文字と小文字・ひらがなとカタカナの違いはそろえる（D-277）
  assert.deepEqual(
    candidates(
      bought("ﾄﾏﾄ", 4, 4),
      bought("ＢＩＧ Milk", 4, 4),
      listed("とまと"),
      listed("big milk"),
    ),
    [],
  );
  assert.deepEqual(candidates(bought("牛乳", 4, 4), listed("牛乳プリン")), [
    "牛乳",
  ]);
});

test("20件まで", () => {
  const items = Array.from({ length: 25 }, (_, index) =>
    bought(`品${index + 1}`, 4, 4),
  );
  assert.equal(restockCandidates(items, TODAY).length, RESTOCK_MAX);
});

test("日本時間の日付が変わると、判定し直す", () => {
  // 日本時間の 12/21 23:30 に買った、4日ごとの項目
  const milk = bought("牛乳", 0, 4, {
    last_checked_at: "2026-12-21T14:30:00Z",
  });
  assert.deepEqual(names(restockCandidates([milk], "2026-12-24")), []);
  assert.deepEqual(names(restockCandidates([milk], "2026-12-25")), ["牛乳"]);
  assert.deepEqual(names(restockCandidates([milk], "2026-12-29")), ["牛乳"]);
  assert.deepEqual(names(restockCandidates([milk], "2026-12-30")), []);
});

test("候補に出した項目は定番に重ねず、候補がなければ今の並びのまま", () => {
  const groups = [group(1, "乳製品"), group(2, "日用品")];
  const milk = bought("牛乳", 6, 4, { group_id: 1 });
  const yogurt = bought("ヨーグルト", 1, 7, { group_id: 1 });
  const soap = bought("洗剤", 30, 30, { group_id: 2 });
  const tofu = bought("豆腐", 2, null);
  const items = [tofu, soap, milk, yogurt];

  const usual = usualShopping(groups, items, TODAY);
  assert.deepEqual(names(usual.restock), ["牛乳", "洗剤"]);
  assert.deepEqual(
    usual.sections.map((section) => [section.name, names(section.items)]),
    [
      ["乳製品", ["ヨーグルト"]],
      [null, ["豆腐"]],
    ],
  );

  const before = usualShopping(groups, items, "2026-12-18");
  assert.deepEqual(before.restock, []);
  assert.deepEqual(
    before.sections.map((section) => [section.name, names(section.items)]),
    [
      ["乳製品", ["牛乳", "ヨーグルト"]],
      ["日用品", ["洗剤"]],
      [null, ["豆腐"]],
    ],
  );
});

test("同じ割合のときは、グループの順・未分類は最後のリストの順に並べる", () => {
  const usual = usualShopping(
    [group(2, "野菜"), group(1, "乳製品")],
    [
      bought("豆腐", 4, 4),
      bought("牛乳", 4, 4, { group_id: 1 }),
      bought("にんじん", 4, 4, { group_id: 2 }),
    ],
    TODAY,
  );
  assert.deepEqual(names(usual.restock), ["にんじん", "牛乳", "豆腐"]);
});

test("上限を超えた候補と、同じ名前で候補にしなかった項目は、定番に残す", () => {
  const items = Array.from({ length: 23 }, (_, index) =>
    bought(`品${index + 1}`, 4, 4),
  );
  const old = bought("品1", 8, 4);
  const usual = usualShopping([], [...items, old], TODAY);
  assert.equal(usual.restock.length, 20);
  assert.deepEqual(names(usual.sections[0].items), [
    "品21",
    "品22",
    "品23",
    "品1",
  ]);
});

test("選んだ後に、ほかのメンバーが戻した・買った・足した項目は選んだままにしない", () => {
  const milk = bought("牛乳", 6, 4);
  const yogurt = bought("ヨーグルト", 1, 7);
  const usualOf = (...items) => usualShopping([], items, TODAY);
  const picked = (item, restock) => ({
    id: item.id,
    lastCheckedAt: item.last_checked_at,
    restock,
  });
  const selections = [picked(yogurt, false), picked(milk, true)];
  const selected = (...items) =>
    selectedUsualIds(usualOf(...items), selections);

  assert.deepEqual(selected(milk, yogurt), [yogurt.id, milk.id]);
  // 戻した（チェックが外れた）
  assert.deepEqual(selected({ ...milk, is_checked: false }, yogurt), [
    yogurt.id,
  ]);
  // 戻して買った
  const now = daysAgo(0);
  assert.deepEqual(
    selected(
      { ...milk, last_checked_at: now },
      { ...yogurt, last_checked_at: now },
    ),
    [],
  );
  // 同じ名前の項目を足した・それを買った
  const added = bought("牛乳", 0, null, {
    is_checked: false,
    last_checked_at: null,
    previous_checked_at: null,
  });
  assert.deepEqual(selected(milk, yogurt, added), [yogurt.id]);
  assert.deepEqual(
    selected(milk, yogurt, {
      ...added,
      is_checked: true,
      last_checked_at: now,
    }),
    [yogurt.id],
  );
  // 消した
  assert.deepEqual(selected(milk), [milk.id]);
  // 1秒でも違う日時は、別のチェック（時間の幅では比べない、D-280）
  const later = new Date(Date.parse(yogurt.last_checked_at) + 1000);
  assert.deepEqual(
    selected(milk, { ...yogurt, last_checked_at: later.toISOString() }),
    [milk.id],
  );
  // 書き方が違っても、同じ時刻なら同じチェック
  assert.deepEqual(
    selected(milk, {
      ...yogurt,
      last_checked_at: new Date(yogurt.last_checked_at).toISOString(),
    }),
    [yogurt.id, milk.id],
  );
});

test("保存の前に選んだ項目は、自分のチェックが保存できて日時が替わっても選んだまま（D-280）", async () => {
  const { rememberSavedCheck } =
    await import("../src/features/lists/savedChecks.ts");
  // 付けたばかりで、端末の時刻（保存の前）を出している
  const shown = "2026-12-25T03:00:02.345Z";
  const saved = "2026-12-25T03:00:05.000000Z";
  const egg = bought("卵", 0, 7, { last_checked_at: shown });
  const selections = [{ id: egg.id, lastCheckedAt: shown, restock: false }];
  const selected = (item) =>
    selectedUsualIds(usualShopping([], [item], TODAY), selections);

  assert.deepEqual(selected(egg), [egg.id]);
  // 保存できる前に日時が替わったのは、ほかの人のチェック
  assert.deepEqual(selected({ ...egg, last_checked_at: saved }), []);
  rememberSavedCheck(egg.id, shown, saved);
  assert.deepEqual(selected({ ...egg, last_checked_at: saved }), [egg.id]);
  // 画面がまだ端末の時刻のままでも同じ
  assert.deepEqual(selected(egg), [egg.id]);
  // 保存できた後に、ほかの人が戻して買い直した（数秒後でも別のチェック）
  assert.deepEqual(
    selected({ ...egg, last_checked_at: "2026-12-25T03:00:20.000000Z" }),
    [],
  );
});
