import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  NO_RESTOCK_BAR_MEMORY,
  RESTOCK_BAR_MAX_LISTS,
  RESTOCK_BAR_MAX_SKIPPED,
  isSkipped,
  parseRestockBar,
  restockBarCandidates,
  restockBarKey,
  restockBarNames,
  restockBarRest,
  restockBarScript,
  restockBarSkipTargets,
  restockNameWidth,
  setRestockBarShown,
  skipRestockBar,
} = await import("../src/features/lists/restockBar.ts");
const { restockOf, usualShopping } =
  await import("../src/features/saved-items/usualShopping.ts");
const { reusableItems } =
  await import("../src/features/lists/shownContents.ts");
const { rememberSavedCheck } =
  await import("../src/features/lists/savedChecks.ts");

const TODAY = "2026-12-25";
const LIST = 12;
const NOW = Date.UTC(2026, 11, 25, 3);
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
const group = (id, name, extra = {}) => ({
  id,
  name,
  sort_order: id,
  check_mode: "normal",
  is_checked: false,
  is_hidden: false,
  ...extra,
});
const names = (items) => items.map((item) => item.name);
const timeOf = (item) => Date.parse(item.last_checked_at);
const memoryOf = (raw, listId = LIST) =>
  parseRestockBar(raw).get(listId) ?? NO_RESTOCK_BAR_MEMORY;
// 上の行に出す候補（「いつもの」の買い足し候補から、隠した項目と見送った項目を除いたもの）
const barOf = (groups, items, raw = null, today = TODAY) =>
  restockBarCandidates(
    restockOf(groups, reusableItems(groups, items), today),
    memoryOf(raw).skipped,
  );
const skip = (raw, candidates, items, listId = LIST, now = NOW) =>
  skipRestockBar(
    raw,
    listId,
    candidates,
    items.map((item) => item.id),
    now,
  );

test("上の行の候補は「いつもの」の買い足し候補と同じ並びで、隠した項目だけを除く（D-279）", () => {
  const frozen = group(1, "冷凍", { is_hidden: true });
  const items = [
    bought("牛乳", 7, 7),
    bought("卵", 9, 7),
    bought("バター", 10, 7, { is_hidden: true }),
    bought("冷凍うどん", 10, 7, { group_id: 1 }),
    bought("洗剤", 3, 30),
  ];
  const usual = usualShopping([frozen], reusableItems([frozen], items), TODAY);
  // 「いつもの」には、個別に隠した項目も出る（D-285）。隠したグループの中は出ない（D-293）
  assert.deepEqual(names(usual.restock), ["バター", "卵", "牛乳"]);
  assert.deepEqual(names(barOf([frozen], items)), ["卵", "牛乳"]);
});

test("上の行の候補は、20件に絞った後に除く（「いつもの」にない候補を出さない）", () => {
  const items = Array.from({ length: 25 }, (_, index) =>
    bought(`品${index}`, 20 - index * 0.1, 10),
  );
  const restock = restockOf([], items, TODAY);
  assert.equal(restock.length, 20);
  const raw = skip(null, restock, items);
  // 20件を見送っても、21件目からは繰り上げない（「いつもの」の買い足し候補にも出ていないため）
  assert.deepEqual(barOf([], items, raw), []);
  assert.equal(restockOf([], items, TODAY).length, 20);
});

test("usualShopping は、渡された買い足し候補をそのまま使う（2回選ばない）", () => {
  const items = [bought("牛乳", 7, 7), bought("卵", 9, 7)];
  const restock = restockOf([], items, TODAY);
  assert.equal(usualShopping([], items, TODAY, restock).restock, restock);
  assert.deepEqual(usualShopping([], items, TODAY).restock, restock);
});

test("「×」で見送った候補は出さず、「いつもの」の買い足し候補は変えない", () => {
  const items = [
    bought("牛乳", 7, 7),
    bought("卵", 9, 7),
    bought("パン", 3, 3),
  ];
  const before = barOf([], items);
  assert.deepEqual(names(before), ["卵", "牛乳", "パン"]);
  const raw = skip(null, before, items);
  assert.deepEqual(barOf([], items, raw), []);
  assert.deepEqual(names(restockOf([], items, TODAY)), ["卵", "牛乳", "パン"]);
});

test("見送った後に時期が来た候補だけを出し、見送った候補は翌日も出さない", () => {
  const milk = bought("牛乳", 7, 7);
  // 30日ごとの洗剤は、23日目はまだ（80%は24日目から）
  const soap = bought("洗剤", 23, 30);
  const items = [milk, soap];
  const raw = skip(null, barOf([], items), items);
  assert.deepEqual(barOf([], items, raw), []);
  assert.deepEqual(names(barOf([], items, raw, "2026-12-26")), ["洗剤"]);
});

test("見送った候補は、次にチェックして、また時期が来たら出す", () => {
  const milk = bought("牛乳", 7, 7);
  const raw = skip(null, [milk], [milk]);
  assert.deepEqual(barOf([], [milk], raw), []);
  // 12/25 に買い直した → 1/1 にまた時期が来る
  const again = { ...milk, last_checked_at: daysAgo(0) };
  assert.deepEqual(barOf([], [again], raw), []);
  assert.deepEqual(names(barOf([], [again], raw, "2027-01-01")), ["牛乳"]);
});

test("チェックの取り消し・履歴の削除で前回のチェックが戻っても、見送りは外さない", () => {
  const milk = bought("牛乳", 7, 7);
  const skipped = memoryOf(skip(null, [milk], [milk])).skipped;
  // 買い直した（新しいチェック）→ 見送りは効かない
  const again = { ...milk, last_checked_at: daysAgo(0) };
  assert.equal(isSkipped(again, skipped), false);
  // その購入を取り消した（1分以内に外す D-122・「元に戻す」・最新の履歴の削除 D-288）→ 見送ったときの日時に戻る
  assert.equal(isSkipped(milk, skipped), true);
  // 見送った履歴そのものを消して、もっと前の日時になったときも出さない
  assert.equal(
    isSkipped({ ...milk, last_checked_at: daysAgo(14) }, skipped),
    true,
  );
  // 履歴を全部消した項目（前回のチェックなし）は、候補にならないので見送りでもない
  assert.equal(isSkipped({ ...milk, last_checked_at: null }, skipped), false);
});

test("同じ商品（名前とメモが同じ）の別の項目も一緒に見送り、候補が替わっても出直さない", () => {
  // グループだけが違う同じ商品。候補になるのは、最後に買った1つ（D-278・D-284）
  const groups = [group(1, "食品"), group(2, "冷蔵")];
  const latest = bought("牛乳", 7, 7, { group_id: 1 });
  const older = bought("牛乳", 9, 7, { group_id: 2 });
  const other = bought("牛乳", 8, 7, { group_id: 2, memo: "低脂肪" });
  const items = [latest, older, other];
  assert.deepEqual(barOf(groups, items), [other, latest]);
  // 候補だけを見送ると、最後に買った項目の履歴を消したとき、同じ商品の別の項目が候補に替わって出直す
  const alone = skip(null, [other, latest], items);
  const undone = [{ ...latest, last_checked_at: daysAgo(14) }, older, other];
  assert.deepEqual(barOf(groups, undone, alone), [older]);
  // 同じ商品の項目をまとめて見送ると、出直さない
  const targets = restockBarSkipTargets(
    [other, latest],
    reusableItems(groups, items),
  );
  assert.deepEqual(names(targets), ["牛乳", "牛乳", "牛乳"]);
  const together = skip(null, targets, items);
  assert.deepEqual(barOf(groups, undone, together), []);
  // 最後に買った項目を削除しても出直さない
  assert.deepEqual(barOf(groups, [older, other], together), []);
  // 別の項目のほうを買い直して、また時期が来たら出す
  const rebought = [latest, { ...older, last_checked_at: daysAgo(6) }, other];
  assert.deepEqual(barOf(groups, rebought, together), [rebought[1]]);
  // メモの違う商品だけを見送ったときは、同じ名前でも別の商品は巻き込まない
  const onlyOther = restockBarSkipTargets(
    [other],
    reusableItems(groups, items),
  );
  assert.deepEqual(onlyOther, [other]);
});

test("自分のチェックの保存の前に出していた端末の時刻は、保存できた日時で比べる", () => {
  const milk = bought("牛乳", 7, 7);
  const shown = "2026-12-18T03:00:07.123Z";
  rememberSavedCheck(milk.id, shown, milk.last_checked_at);
  const raw = skip(null, [{ ...milk, last_checked_at: shown }], [milk]);
  assert.equal(memoryOf(raw).skipped.get(milk.id), timeOf(milk));
  assert.equal(isSkipped(milk, memoryOf(raw).skipped), true);
});

test("覚えるのはIDと日時の数字だけで、名前・メモは入れない", () => {
  const milk = bought("牛乳", 7, 7, { memo: "低脂肪" });
  const raw = skip(null, [milk], [milk]);
  assert.deepEqual(JSON.parse(raw), {
    lists: { [LIST]: { skipped: { [milk.id]: timeOf(milk) }, at: NOW } },
  });
  assert.equal(raw.includes("牛乳") || raw.includes("低脂肪"), false);
});

test("利用者ごとに鍵を分け、リストごとに覚える", () => {
  assert.notEqual(restockBarKey(1), restockBarKey(2));
  const milk = bought("牛乳", 7, 7);
  const egg = bought("卵", 9, 7);
  let raw = skip(null, [milk], [milk], 1);
  raw = skip(raw, [egg], [egg], 2);
  assert.deepEqual([...memoryOf(raw, 1).skipped.keys()], [milk.id]);
  assert.deepEqual([...memoryOf(raw, 2).skipped.keys()], [egg.id]);
  assert.equal(memoryOf(raw, 3), NO_RESTOCK_BAR_MEMORY);
});

test("見送りを足しても、候補から外れているだけの項目の見送りは残し、なくなった項目の分だけ消す", () => {
  const milk = bought("牛乳", 7, 7);
  const egg = bought("卵", 9, 7);
  const gone = bought("消した項目", 9, 7);
  let raw = skip(null, [milk, gone], [milk, egg, gone]);
  // 牛乳は買い直して候補から外れている。「消した項目」はリストから消えた
  raw = skip(raw, [egg], [milk, egg]);
  assert.deepEqual(
    [...memoryOf(raw).skipped.keys()].sort(),
    [milk.id, egg.id].sort(),
  );
});

test("同じ項目をもう一度見送ったら、新しい前回のチェックに置き換える（1項目1件）", () => {
  const milk = bought("牛乳", 14, 7);
  let raw = skip(null, [milk], [milk]);
  const again = { ...milk, last_checked_at: daysAgo(7) };
  raw = skip(raw, [again], [again]);
  assert.deepEqual([...memoryOf(raw).skipped], [[milk.id, timeOf(again)]]);
});

test("表示の設定は見送りと別に覚え、オフにしてオンへ戻しても見送りは残る", () => {
  const milk = bought("牛乳", 7, 7);
  let raw = skip(null, [milk], [milk]);
  raw = setRestockBarShown(raw, LIST, false, NOW + 1);
  assert.equal(memoryOf(raw).off, true);
  assert.equal(memoryOf(raw).skipped.get(milk.id), timeOf(milk));
  raw = setRestockBarShown(raw, LIST, true, NOW + 2);
  assert.equal(memoryOf(raw).off, false);
  assert.equal(isSkipped(milk, memoryOf(raw).skipped), true);
  // オフのまま見送りを足しても、設定はオフのまま
  raw = setRestockBarShown(raw, LIST, false, NOW + 3);
  raw = skip(raw, [milk], [milk]);
  assert.equal(memoryOf(raw).off, true);
});

test("覚えるものがなくなったら、値ごと消す", () => {
  assert.equal(setRestockBarShown(null, LIST, true, NOW), null);
  const raw = setRestockBarShown(null, LIST, false, NOW);
  assert.deepEqual(JSON.parse(raw), {
    lists: { [LIST]: { off: true, at: NOW } },
  });
  assert.equal(setRestockBarShown(raw, LIST, true, NOW), null);
  // リストから項目がなくなったら、見送りも消える
  const milk = bought("牛乳", 7, 7);
  assert.equal(skip(skip(null, [milk], [milk]), [], []), null);
});

test("覚える量を限る（リストは最後に書いた順、見送りは前回のチェックが新しい順）", () => {
  let raw = null;
  for (let listId = 1; listId <= RESTOCK_BAR_MAX_LISTS + 5; listId++) {
    raw = setRestockBarShown(raw, listId, false, NOW + listId);
  }
  const lists = parseRestockBar(raw);
  assert.equal(lists.size, RESTOCK_BAR_MAX_LISTS);
  assert.equal(lists.has(5), false);
  assert.equal(lists.has(6), true);
  assert.equal(lists.has(RESTOCK_BAR_MAX_LISTS + 5), true);

  const many = Array.from(
    { length: RESTOCK_BAR_MAX_SKIPPED + 10 },
    (_, index) => bought(`品${index}`, index + 1, 400),
  );
  const skipped = memoryOf(skip(null, many, many)).skipped;
  assert.equal(skipped.size, RESTOCK_BAR_MAX_SKIPPED);
  assert.equal(skipped.has(many[0].id), true);
  assert.equal(skipped.has(many.at(-1).id), false);
});

test("壊れた値・書き換えられた値でも止まらず、形の合う所だけを使う", () => {
  for (const raw of [
    null,
    "",
    "{",
    "null",
    "[]",
    "1",
    '"x"',
    '{"lists":null}',
    '{"lists":[]}',
    '{"lists":{"x":{"off":true}}}',
    '{"lists":{"12":null}}',
    '{"lists":{"12":{"off":"yes","skipped":[1,2]}}}',
    '{"lists":{"-1":{"off":true},"1.5":{"off":true},"0":{"off":true}}}',
  ]) {
    assert.equal(parseRestockBar(raw).size, 0, String(raw));
  }
  const mixed = parseRestockBar(
    JSON.stringify({
      lists: {
        12: {
          off: 1,
          skipped: { 3: 1000, x: 1000, 4: "1000", 5: -1, 6: null, 7: 2000 },
          at: "x",
        },
      },
    }),
  ).get(12);
  assert.equal(mixed.off, false);
  assert.deepEqual(
    [...mixed.skipped],
    [
      [3, 1000],
      [7, 2000],
    ],
  );
  assert.equal(mixed.at, 0);
  // 壊れた値の上からも書ける
  const milk = bought("牛乳", 7, 7);
  assert.equal(memoryOf(skip("{", [milk], [milk])).skipped.size, 1);
});

test("名前のおおよその幅は、文字の種類で多めに見積もる（短い名前の余りを、並べる長い名前に回す）", () => {
  assert.equal(restockNameWidth(""), 0);
  // かな・漢字・全角は1文字で1
  assert.equal(restockNameWidth("卵"), 1);
  assert.equal(restockNameWidth("洗濯用の洗剤"), 6);
  assert.equal(restockNameWidth("Ａ４ノート"), 5);
  // 英数字は狭い。広い文字（m・W など）と大文字は、少なく見積もらない
  assert.equal(restockNameWidth("tofu 2"), 3.9);
  assert.equal(restockNameWidth("USB"), 2.3);
  assert.equal(restockNameWidth("mW@%"), 4);
  // 半角カナ（濁点も1文字）
  assert.equal(restockNameWidth("ｶﾞｰｾﾞ"), 2.5);
  // 絵文字・記号は広め
  assert.equal(restockNameWidth("🥛"), 1.4);
  assert.equal(restockNameWidth("⭐"), 1.4);
});

test("行に出す名前は2件まで。同じ名前（メモだけが違う）は続けて出さない", () => {
  const item = (name, memo = null) => bought(name, 7, 7, { memo });
  assert.deepEqual(restockBarNames([]), []);
  assert.deepEqual(restockBarNames([item("牛乳")]), ["牛乳"]);
  assert.deepEqual(restockBarNames([item("牛乳"), item("卵"), item("パン")]), [
    "牛乳",
    "卵",
  ]);
  assert.deepEqual(
    restockBarNames([
      item("おしりふき", "自宅用"),
      item("オシリフキ", "保育園用"),
      item("ミルク"),
    ]),
    ["おしりふき", "ミルク"],
  );
  assert.deepEqual(
    restockBarNames([
      item("おしりふき", "自宅用"),
      item("おしりふき", "保育園用"),
    ]),
    ["おしりふき"],
  );
  assert.equal(restockBarRest(4, 2), "ほか2件");
  assert.equal(restockBarRest(2, 1), "ほか1件");
  assert.equal(restockBarRest(2, 2), "");
  assert.equal(restockBarRest(1, 1), "");
});

// ページを読み込んだ直後の文を、にせの document・localStorage で動かす。付けた印を返す（付けなければ null）
function runScript(script, stored) {
  let mark = null;
  const document = {
    currentScript: {
      parentElement: {
        setAttribute(name, value) {
          assert.equal(name, "data-restock-bar");
          mark = value;
        },
      },
    },
  };
  const localStorage = {
    getItem(key) {
      if (stored instanceof Error) throw stored;
      return key in stored ? stored[key] : null;
    },
  };
  new Function("document", "localStorage", script)(document, localStorage);
  return mark;
}

test("読み込んだ直後の文は、覚えた値と同じ決まりで、出さない行と名前を待つ行に印を付ける", () => {
  const USER = 7;
  const milk = bought("牛乳", 7, 7);
  const egg = bought("卵", 9, 7);
  const items = [milk, egg];
  const candidates = barOf([], items);
  const script = restockBarScript(USER, LIST, candidates);
  const stored = (raw, user = USER) => ({ [restockBarKey(user)]: raw });

  // 何も覚えていない・ほかの利用者やリストの値・壊れた値・読めない端末：サーバーで描いたまま出す
  assert.equal(runScript(script, {}), null);
  assert.equal(runScript(script, stored(skip(null, items, items), 8)), null);
  assert.equal(runScript(script, stored(skip(null, items, items, 99))), null);
  assert.equal(runScript(script, stored("{")), null);
  assert.equal(runScript(script, new Error("読めない")), null);
  // 設定がオフ・全部を見送っている：描く前に隠す
  assert.equal(
    runScript(script, stored(setRestockBarShown(null, LIST, false, NOW))),
    "off",
  );
  assert.equal(runScript(script, stored(skip(null, items, items))), "off");
  // 一部を見送っている：名前だけ待つ
  assert.equal(runScript(script, stored(skip(null, [milk], items))), "wait");
  // 見送った後に買い直した項目は、見送りに数えない（restockBarCandidates と同じ）
  const again = { ...milk, last_checked_at: daysAgo(0) };
  const raw = skip(null, items, items);
  assert.equal(
    runScript(restockBarScript(USER, LIST, [again, egg]), stored(raw)),
    "wait",
  );
  assert.deepEqual(restockBarCandidates([again, egg], memoryOf(raw).skipped), [
    again,
  ]);
  // 文に入るのは数字だけ（名前は入れない）
  assert.equal(script.includes("牛乳"), false);
});
