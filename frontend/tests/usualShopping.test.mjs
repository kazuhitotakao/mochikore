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
      addedIds: new Set(),
      groupNames: new Map(),
    },
  );
});

// D-284：同じ名前の項目の見分け方・まとめ方。at はチェックした日時
const named = (id, name, memo, groupId, at, extra = {}) => ({
  ...item(id, name, groupId, 2),
  memo,
  last_checked_at: at,
  ...extra,
});
const rowsOf = (items) => items.map((row) => [row.name, row.memo]);

test("名前が同じでメモが違う項目は別の行にして、グループの中で隣に並べる（D-284）", () => {
  const usual = usualShopping(
    [group(1, "食品")],
    [
      named(1, "卵", null, 1, day),
      named(2, "牛乳", "低脂肪", 1, day),
      named(3, "食パン", "6枚切り", 1, day),
      named(4, "牛乳", "1リットル", 1, day),
      // 片方だけメモがない項目も、別の行
      named(5, "牛乳", null, 1, day),
      named(6, "バター", null, 1, day),
    ],
    "2026-12-18",
  );
  assert.deepEqual(rowsOf(usual.sections[0].items), [
    ["卵", null],
    ["牛乳", "低脂肪"],
    ["牛乳", "1リットル"],
    ["牛乳", null],
    ["食パン", "6枚切り"],
    ["バター", null],
  ]);
});

test("名前もメモも同じ・同じグループの項目は、最後にチェックした1行にまとめる（D-284）", () => {
  const older = named(1, "牛乳", "1リットル", 1, before);
  const newest = named(2, "牛乳", "1リットル", 1, day);
  const usual = usualShopping(
    [group(1, "食品")],
    [older, named(3, "卵", null, 1, day), newest],
    "2026-12-18",
  );
  // 位置は最初に出た所。出すのは最後にチェックした項目だけで、まとめた項目は変えない
  assert.deepEqual(usual.sections[0].items, [
    newest,
    usual.sections[0].items[1],
  ]);
  assert.deepEqual(rowsOf(usual.sections[0].items), [
    ["牛乳", "1リットル"],
    ["卵", null],
  ]);
  assert.deepEqual([...usual.addedIds], []);
});

test("全角半角・大文字小文字・ひらがなカタカナ・前後の空白だけが違う名前とメモは、同じ項目にする（D-284）", () => {
  const usual = usualShopping(
    [],
    [
      named(1, "おしりふき", "Ｍサイズ", null, before),
      named(2, "ｵｼﾘﾌｷ", "mサイズ ", null, day),
      named(3, " オシリフキ", "MサイズX", null, day),
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.sections[0].items.map((row) => row.id),
    [2, 3],
  );
});

test("一部だけ合う名前は別の項目で、隣にも寄せない（D-284）", () => {
  const usual = usualShopping(
    [],
    [
      named(1, "牛乳", null, null, day),
      named(2, "卵", null, null, day),
      named(3, "低脂肪牛乳", null, null, day),
      named(4, "コーヒー牛乳", null, null, day),
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.sections[0].items.map((row) => row.name),
    ["牛乳", "卵", "低脂肪牛乳", "コーヒー牛乳"],
  );
});

test("グループが違う同じ項目は、それぞれのグループの下に出し、またいで寄せない（D-284）", () => {
  const usual = usualShopping(
    [group(1, "食品"), group(2, "保育園用品")],
    [
      named(1, "おむつ", "Mサイズ", 1, day),
      named(2, "卵", null, 1, day),
      named(3, "おむつ", "Mサイズ", 2, day),
      named(4, "おむつ", "Mサイズ", null, day),
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.sections.map((section) => [
      section.name,
      section.items.map((row) => row.id),
    ]),
    [
      ["食品", [1, 2]],
      ["保育園用品", [3]],
      [null, [4]],
    ],
  );
});

test("定番と「最近買ったもの」に分かれる同じ項目は、まとめずにそれぞれに出す（D-284）", () => {
  const usual = usualShopping(
    [],
    [named(1, "納豆", null, null, day), once(2, "納豆", before)],
    "2026-12-18",
  );
  assert.deepEqual(
    [
      usual.sections[0].items.map((row) => row.id),
      usual.recent.map((row) => row.id),
    ],
    [[1], [2]],
  );
});

test("今日のリストに見分けのつかない同じ項目があれば「追加済み」にする。メモが違えばしない（D-284）", () => {
  const usual = usualShopping(
    [group(1, "食品")],
    [
      named(1, "食パン", "6枚切り", 1, before),
      // 同じ項目が、今日のリストにある（チェックが外れている）
      named(2, "食パン", "6枚切り", 1, day, { is_checked: false }),
      named(3, "食パン", "8枚切り", 1, day),
      named(4, "バター", null, 1, day),
      // 足したばかりで、チェックしたことがない同じ項目（どの並びにも出ない）
      { ...item(5, "バター", 1, 0, false) },
      // グループが違う同じ名前は、今日のリストにあっても別の項目
      named(6, "卵", null, 1, day),
      { ...item(7, "卵", null, 0, false) },
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.sections[0].items.map((row) => [row.id, usual.addedIds.has(row.id)]),
    [
      [2, true],
      [3, false],
      [4, true],
      [6, false],
    ],
  );
});

test("「最近買ったもの」も同じ項目を1行にまとめ、同じ名前をグループが違っても隣に寄せる（D-284）", () => {
  const at = (date) => `2026-12-${date}T01:00:00Z`;
  const bought = (id, name, memo, groupId, date) => ({
    ...once(id, name, at(date)),
    memo,
    group_id: groupId,
  });
  const usual = usualShopping(
    [group(1, "日用品"), group(2, "保育園用品")],
    [
      bought(1, "ティッシュ", null, 1, 17),
      bought(2, "電池", "単3", 1, 16),
      bought(3, "おむつ", "Mサイズ", 2, 15),
      bought(7, "おしりふき", null, 2, 14),
      bought(4, "おむつ", "Mサイズ", null, 13),
      bought(5, "電池", "単4", 1, 13),
      // 同じ項目の古いほう：まとめて出さない
      bought(6, "ティッシュ", null, 1, 12),
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.recent.map((row) => row.id),
    [1, 2, 5, 3, 4, 7],
  );
  // 名前もメモも同じでグループだけが違う行に、グループ名を添える（グループの外の項目には添えない）
  assert.deepEqual([...usual.groupNames], [[3, "保育園用品"]]);
});

test("「最近買ったもの」は、まとめた後の新しい20件を出す（D-284）", () => {
  const items = Array.from({ length: 25 }, (_, index) =>
    once(
      index + 1,
      `品${index + 1}`,
      `2026-12-17T01:${String(59 - index).padStart(2, "0")}:00Z`,
    ),
  );
  // 新しい2件と同じ項目（古い）を足しても、件数は減らない
  const usual = usualShopping(
    [],
    [once(101, "品1", before), once(102, "品2", before), ...items],
    "2026-12-18",
  );
  assert.equal(usual.recent.length, RECENT_PURCHASES_MAX);
  assert.deepEqual(
    [usual.recent[0].id, usual.recent[1].id, usual.recent.at(-1).name],
    [1, 2, "品20"],
  );
});

test("選んだ後に、同じ項目がリストに足された・行の代表が替わった項目は、選んだままにしない（D-284）", async () => {
  const { selectedUsualIds } =
    await import("../src/features/saved-items/usualShopping.ts");
  const milk = named(1, "牛乳", "1リットル", null, day);
  const older = named(2, "牛乳", "1リットル", null, before);
  const selections = [
    { id: 1, lastCheckedAt: day, hidden: false, restock: false },
  ];
  const selected = (...items) =>
    selectedUsualIds(usualShopping([], items, "2026-12-18"), selections);

  assert.deepEqual(selected(milk, older), [1]);
  // ほかのメンバーが、同じ項目を新しく足した
  assert.deepEqual(selected(milk, older, item(3, "牛乳", null, 0, false)), [1]);
  assert.deepEqual(
    selected(milk, older, {
      ...item(3, "牛乳", null, 0, false),
      memo: "1リットル",
    }),
    [],
  );
  // まとめていたもう1つが、今日のリストへ戻された
  assert.deepEqual(selected(milk, { ...older, is_checked: false }), []);
  // まとめていたもう1つが買われて、行の代表が替わった
  assert.deepEqual(
    selected(milk, { ...older, last_checked_at: "2026-12-19T01:00:00Z" }),
    [],
  );
});

const { photoAddedNotice, reuseNotice, seenCheckedAts, splitReturned } =
  await import("../src/features/saved-items/usualShopping.ts");
const { reuseWords } = await import("../src/features/lists/recurring.ts");
// D-287：知らせの言葉。買い物のリストと、ほかのリスト
const shopping = reuseWords("買い物");
const general = reuseWords("その他");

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

test("戻した結果を、戻した項目と、買われていて・隠されていて戻さなかった項目に分ける（D-280・D-285・D-293）", () => {
  const screen = [
    item(1, "牛乳", null, 2),
    item(2, "卵", null, 2),
    item(3, "食パン", null, 2),
    item(4, "米", null, 2),
    { ...item(5, "小麦粉", null, 2, false), is_hidden: true },
    item(6, "ラップ", null, 2),
    item(7, "納豆", null, 2),
    { ...item(8, "年賀はがき", null, 1), is_hidden: true },
  ];
  const saved = [
    // 戻した
    { ...screen[0], is_checked: false },
    // 見た後に家族が買っていたので、Laravel がチェック済みのまま返した
    { ...screen[1], last_checked_at: "2026-12-25T03:00:00Z" },
    // 家族が先に戻していた（画面でも、もう外れている）
    { ...screen[2], is_checked: false },
    // 再表示して戻した（チェックは元から外れている）
    { ...screen[4], is_hidden: false },
    // 見た後に家族がグループごと隠していたので、Laravel が何も変えずに返した（項目の is_hidden は false のまま）
    screen[5],
    // 画面にはまだチェック済みと出ているが、家族が先に戻していた（Laravel は戻していない）
    { ...screen[6], is_checked: false },
    // 隠れていると分かって選んだ項目が、見た後に買われていた（隠れたまま、チェック済みで返した）
    { ...screen[7], last_checked_at: "2026-12-25T03:00:00Z" },
  ];
  const { returned, bought, hidden } = splitReturned(
    [
      screen[0],
      screen[1],
      { ...screen[2], is_checked: false },
      screen[3],
      screen[4],
      screen[5],
      screen[6],
      screen[7],
    ],
    saved,
    [
      { id: 1, was_checked: true, was_hidden: false },
      { id: 5, was_checked: false, was_hidden: true },
    ],
    [6],
  );
  assert.deepEqual(
    [returned, bought, hidden].map((rows) => rows.map((row) => row.name)),
    [["牛乳", "小麦粉"], ["卵", "年賀はがき"], ["ラップ"]],
  );
  // 名前は、画面の行のもの（保存中の編集を含む）を返す
  assert.equal(returned[0], screen[0]);
  // 戻した項目の答えが届かなければ、戻した項目なしとして扱う
  assert.deepEqual(splitReturned(screen, saved, [], []).returned, []);
});

test("戻した結果の知らせは「追加しました」と書き、買われていた項目があるときに短い文で続ける（D-271・D-280・D-281）", () => {
  const milk = { name: "牛乳" };
  const egg = { name: "卵" };
  const rice = { name: "米" };
  assert.equal(reuseNotice(shopping, [], []), "");
  // 買われていた項目がなければ、戻した項目だけ
  assert.equal(reuseNotice(shopping, [egg], []), "「卵」を追加しました。");
  assert.equal(reuseNotice(shopping, [egg, rice], []), "2件を追加しました。");
  // 一部が購入済み
  assert.equal(
    reuseNotice(shopping, [egg, rice], [milk]),
    "2件を追加しました。牛乳は購入済みです。",
  );
  assert.equal(
    reuseNotice(shopping, [egg], [milk]),
    "1件を追加しました。牛乳は購入済みです。",
  );
  // 複数が購入済み
  assert.equal(
    reuseNotice(shopping, [egg, rice], [milk, milk, milk]),
    "2件を追加しました。ほか3件は購入済みです。",
  );
  // すべて購入済み
  assert.equal(
    reuseNotice(shopping, [], [milk, egg]),
    "選んだ商品はすべて購入済みです。",
  );
  // 1件だけ選んで購入済み（追加欄の候補も同じ）
  assert.equal(reuseNotice(shopping, [], [milk]), "牛乳は購入済みです。");
  // お気に入りなども一緒に足したときは、すべてとは言わない
  assert.equal(
    reuseNotice(shopping, [], [milk, egg], 3),
    "2件は購入済みです。",
  );
  assert.equal(reuseNotice(shopping, [], [milk], 3), "牛乳は購入済みです。");
});

test("写真から足した知らせは、新しい項目と、リストにあった項目を合わせた件数で書く（SC-22-12）", () => {
  const milk = { name: "牛乳" };
  const egg = { name: "卵" };
  const rice = { name: "米" };
  const notice = (...args) => photoAddedNotice(shopping, ...args);
  assert.equal(notice(4, [], [], []), "4件を追加しました。");
  // 今ある項目だけなら、「選んで追加」と同じ文
  assert.equal(notice(0, [milk], [], []), "「牛乳」を追加しました。");
  assert.equal(notice(0, [milk, egg, rice], [], []), "3件を追加しました。");
  assert.equal(notice(0, [], [milk], []), "牛乳は購入済みです。");
  // 両方
  assert.equal(notice(4, [milk, egg, rice], [], []), "7件を追加しました。");
  // 確かめている間に買われた・隠された項目は、足した件数に入れずに続けて書く
  assert.equal(
    notice(1, [egg], [milk], [rice]),
    "2件を追加しました。牛乳は購入済みです。米は隠されています。",
  );
  assert.equal(
    notice(1, [], [milk, egg], []),
    "1件を追加しました。2件は購入済みです。",
  );
});

test("ほかのメンバーが隠していて戻さなかった項目は、最後に続けて知らせる（D-285）", () => {
  const milk = { name: "牛乳" };
  const egg = { name: "卵" };
  const rice = { name: "米" };
  assert.equal(
    reuseNotice(shopping, [], [], 0, [milk]),
    "牛乳は隠されています。",
  );
  assert.equal(
    reuseNotice(shopping, [], [], 0, [milk, egg]),
    "2件は隠されています。",
  );
  assert.equal(
    reuseNotice(shopping, [egg], [], 0, [milk]),
    "「卵」を追加しました。牛乳は隠されています。",
  );
  assert.equal(
    reuseNotice(shopping, [egg, rice], [milk], 0, [milk]),
    "2件を追加しました。牛乳は購入済みです。牛乳は隠されています。",
  );
  // 隠された項目も選んでいたので、「すべて購入済み」とは書かない
  assert.equal(
    reuseNotice(shopping, [], [egg, rice], 0, [milk]),
    "2件は購入済みです。牛乳は隠されています。",
  );
});

test("買い物以外のリストでは、知らせに「購入」「商品」と書かず「チェック済み」「項目」と書く（D-287）", () => {
  const sheets = { name: "シーツの洗濯" };
  const car = { name: "車の洗車" };
  const window = { name: "窓ふき" };
  // 追加できたときの文は、どのカテゴリーでも同じ
  assert.equal(reuseNotice(general, [car], []), "「車の洗車」を追加しました。");
  assert.equal(reuseNotice(general, [car, window], []), "2件を追加しました。");
  assert.equal(
    reuseNotice(general, [car, window], [sheets]),
    "2件を追加しました。シーツの洗濯はチェック済みです。",
  );
  assert.equal(
    reuseNotice(general, [car], [sheets, window, sheets]),
    "1件を追加しました。ほか3件はチェック済みです。",
  );
  assert.equal(
    reuseNotice(general, [], [sheets, car]),
    "選んだ項目はすべてチェック済みです。",
  );
  assert.equal(
    reuseNotice(general, [], [sheets]),
    "シーツの洗濯はチェック済みです。",
  );
  assert.equal(
    reuseNotice(general, [], [sheets, car], 3),
    "2件はチェック済みです。",
  );
  assert.equal(
    reuseNotice(general, [], [car], 0, [sheets]),
    "車の洗車はチェック済みです。シーツの洗濯は隠されています。",
  );
  for (const text of [
    reuseNotice(general, [car], [sheets]),
    reuseNotice(general, [], [sheets, car]),
    reuseNotice(general, [], [sheets, car], 3),
    reuseNotice(general, [car], [sheets, window]),
  ]) {
    assert.doesNotMatch(text, /買|購入|商品/);
  }
});

// D-285：隠した項目の再利用
const hiddenItem = (id, name, groupId, times, isChecked = true) => ({
  ...item(id, name, groupId, times, isChecked),
  is_hidden: true,
});

test("隠したグループの中の項目は、項目を隠していなくても、隠れているものとして渡す（D-285・D-293）", async () => {
  const { isOnList, reusableItems, shownContents } =
    await import("../src/features/lists/shownContents.ts");
  const groups = [
    group(1, "食品"),
    { ...group(2, "季節のもの"), is_hidden: true },
  ];
  const items = [
    item(1, "牛乳", 1, 2),
    hiddenItem(2, "小麦粉", 1, 2),
    hiddenItem(3, "片栗粉", null, 0, false),
    item(4, "カイロ", 2, 2),
    hiddenItem(5, "日焼け止め", 2, 2),
  ];
  const reusable = reusableItems(groups, items);
  assert.deepEqual(
    reusable.map((row) => [row.name, row.is_hidden]),
    [
      ["牛乳", false],
      ["小麦粉", true],
      ["片栗粉", true],
      ["カイロ", true],
      ["日焼け止め", true],
    ],
  );
  // 画面が持つ項目そのものは変えない（グループを再表示したときに、個別に隠した印が残らないように）
  assert.equal(items[3].is_hidden, false);
  // 一覧に見えている分（D-250）は今までどおり、隠した項目も隠したグループの中も除く
  assert.deepEqual(
    shownContents(groups, items).items.map((row) => row.name),
    ["牛乳"],
  );
  // 今日のリストにあるのは、見えていてチェックが外れている項目だけ
  assert.deepEqual(
    [
      item(1, "牛乳", null, 2, false),
      item(1, "牛乳", null, 2),
      hiddenItem(1, "牛乳", null, 2, false),
      hiddenItem(1, "牛乳", null, 2),
    ].map(isOnList),
    [true, false, false, false],
  );
});

test("隠した項目も、定番・「最近買ったもの」に出す。チェックが外れていても「追加済み」にしない（D-285）", () => {
  const usual = usualShopping(
    [group(1, "食品")],
    [
      hiddenItem(1, "小麦粉", 1, 2),
      hiddenItem(2, "片栗粉", 1, 2, false),
      hiddenItem(3, "カード", null, 1, false),
      // 一度もチェックしていない項目は、隠していても出さない
      hiddenItem(4, "新しい品", null, 0, false),
      item(5, "牛乳", 1, 2, false),
    ],
    "2026-12-18",
  );
  assert.deepEqual(
    usual.sections.map((section) => section.items.map((row) => row.name)),
    [["小麦粉", "片栗粉", "牛乳"]],
  );
  assert.deepEqual(
    usual.recent.map((row) => row.name),
    ["カード"],
  );
  assert.deepEqual([...usual.addedIds], [5]);
});

test("見えている項目と隠した項目が同じなら、見えている項目を出す（D-285）", () => {
  const shown = named(1, "牛乳", "1リットル", null, before);
  const hidden = named(2, "牛乳", "1リットル", null, day, { is_hidden: true });
  const rows = (...items) => {
    const usual = usualShopping([], items, "2026-12-18");
    return usual.sections[0].items.map((row) => [
      row.id,
      usual.addedIds.has(row.id),
    ]);
  };
  // 隠したほうが新しくても、見えているほうを出す（選んで、隠した項目を戻さない）
  assert.deepEqual(rows(shown, hidden), [[1, false]]);
  assert.deepEqual(rows(hidden, shown), [[1, false]]);
  // 見えているほうが今日のリストにあれば「追加済み」
  assert.deepEqual(rows({ ...shown, is_checked: false }, hidden), [[1, true]]);
  // 隠したほうだけチェックが外れていても、今日のリストにはないので「追加済み」にしない
  assert.deepEqual(rows(shown, { ...hidden, is_checked: false }), [[1, false]]);
  // どちらも隠れているなら、最後にチェックしたほう
  assert.deepEqual(rows({ ...shown, is_hidden: true }, hidden), [[2, false]]);
});

test("選んだ後に、隠された・再表示された項目は、選んだままにしない（D-285）", async () => {
  const { hiddenSelections, selectedUsualIds } =
    await import("../src/features/saved-items/usualShopping.ts");
  const milk = item(1, "牛乳", null, 2);
  const flour = hiddenItem(2, "小麦粉", null, 2, false);
  const selections = [
    { id: 2, lastCheckedAt: day, hidden: true, restock: false },
    { id: 1, lastCheckedAt: day, hidden: false, restock: false },
  ];
  const selected = (...items) =>
    selectedUsualIds(usualShopping([], items, "2026-12-18"), selections);

  assert.deepEqual(selected(milk, flour), [2, 1]);
  // 選んだ後に、ほかのメンバーが牛乳を隠した（気づかずに戻さない）
  assert.deepEqual(selected({ ...milk, is_hidden: true }, flour), [2]);
  // 選んだ後に、ほかのメンバーが小麦粉を表示に戻した（今日のリストにあるので「追加済み」）
  assert.deepEqual(selected(milk, { ...flour, is_hidden: false }), [1]);
  // 表示に戻して買われていたときも外す
  assert.deepEqual(
    selected(milk, { ...flour, is_hidden: false, is_checked: true }),
    [1],
  );
  // 隠した項目として選んだものだけを、再表示する項目として送る（送るIDの順）
  assert.deepEqual(hiddenSelections(selections, [1, 2]), [2]);
  assert.deepEqual(hiddenSelections(selections, [1]), []);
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

// D-293：隠したグループの中の項目の再利用
const { reusableItems } =
  await import("../src/features/lists/shownContents.ts");

test("隠したグループの中の項目は「いつもの」「最近買ったもの」に出し、買い足し候補には出さない（D-293）", () => {
  const today = "2026-12-25";
  const babyGroup = { ...group(2, "赤ちゃん用品"), is_hidden: true };
  const groups = [group(1, "食品"), babyGroup];
  const due = { purchase_interval_days: 7 };
  const items = [
    // 項目だけを隠したものは、今までどおり買い足し候補に出す（D-285）
    { ...hiddenItem(1, "小麦粉", 1, 2), ...due },
    { ...item(2, "おむつ", 2, 2), ...due },
    { ...item(3, "おしりふき", 2, 2, false), ...due },
    item(4, "哺乳瓶", 2, 1),
    item(5, "粉ミルク", 2, 0, false),
  ];
  const usual = usualShopping(groups, reusableItems(groups, items), today);
  assert.deepEqual(
    usual.restock.map((row) => row.name),
    ["小麦粉"],
  );
  assert.deepEqual(
    usual.sections.map((section) => [
      section.name,
      section.items.map((row) => [row.name, row.is_hidden]),
    ]),
    [
      [
        "赤ちゃん用品",
        [
          ["おむつ", true],
          ["おしりふき", true],
        ],
      ],
    ],
  );
  assert.deepEqual(
    usual.recent.map((row) => row.name),
    ["哺乳瓶"],
  );
  // チェックが外れていても、隠れているので「追加済み」にしない
  assert.equal(usual.addedIds.size, 0);
});

test("グループを再表示し、選んでいない項目だけを個別に隠す。取り消すと元の形に戻る（D-293）", async () => {
  const {
    shownContents,
    withGroupHiddenAgain,
    withGroupsReopened,
    withOthersHidden,
    withOthersShown,
  } = await import("../src/features/lists/shownContents.ts");
  const groups = [
    group(1, "食品"),
    { ...group(2, "赤ちゃん用品"), is_hidden: true, is_checked: true },
  ];
  const items = [
    item(1, "米", 1, 1),
    item(2, "おむつ", 2, 2),
    item(3, "おしりふき", 2, 2),
    // もともと個別にも隠していた項目（item_ids には入らない）
    hiddenItem(4, "粉ミルク", 2, 2),
  ];
  const reopened = { id: 2, was_checked: true, item_ids: [2, 3] };
  const afterGroups = withGroupsReopened(groups, [reopened]);
  const afterItems = withOthersHidden(items, [reopened], [2]);
  const names = (contents) => [
    contents.groups.map((row) => row.name),
    contents.items.map((row) => row.name),
  ];
  assert.deepEqual(names(shownContents(afterGroups, afterItems)), [
    ["食品", "赤ちゃん用品"],
    ["米", "おむつ"],
  ]);
  assert.equal(afterGroups[1].is_checked, false);

  // 取り消し：おむつを隠した後、Laravel がグループごと隠したら、個別の印を外す
  const undone = afterItems.map((row) =>
    row.id === 2 ? { ...row, is_hidden: true } : row,
  );
  assert.deepEqual(withGroupHiddenAgain(afterGroups, reopened), groups);
  assert.deepEqual(withOthersShown(undone, reopened), items);

  // 保存が終わるまでは、見える項目がなくなったグループの見出しだけを先に隠す
  assert.deepEqual(names(shownContents(afterGroups, undone)), [
    ["食品", "赤ちゃん用品"],
    ["米"],
  ]);
  assert.deepEqual(names(shownContents(afterGroups, undone, [2])), [
    ["食品"],
    ["米"],
  ]);
  assert.deepEqual(names(shownContents(afterGroups, afterItems, [2])), [
    ["食品", "赤ちゃん用品"],
    ["米", "おむつ"],
  ]);
});
