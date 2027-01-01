import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { allItems, mapItems, moveItem } =
  await import("../src/features/lists/previewDraft.ts");
const { rememberFailedCheck, rememberSavedCheck } =
  await import("../src/features/lists/savedChecks.ts");
const {
  applyBulkAction,
  bulkActionOf,
  draftFromReading,
  resetChanged,
  resetForList,
  selectionOf,
  toPayload,
  toggleItem,
} = await import("../src/features/photo-reading/reviewDraft.ts");
const { groupNoteOf, noteOf, planOf, reuseBody } =
  await import("../src/features/photo-reading/reviewMarks.ts");

// 今あるリスト（くり返し使うリスト）。at は前回のチェック、checked・hidden は今の状態
const listed = (id, name, { memo = null, at = null, ...state } = {}) => ({
  id,
  name,
  memo,
  last_checked_at: at,
  is_checked: state.checked ?? false,
  is_hidden: state.hidden ?? false,
});
const listOf = (items, { recurring = true, groups = [] } = {}) => ({
  id: 1,
  title: "家族の買い物",
  recurring,
  groups,
  items,
});
const day = (number) =>
  `2026-12-${String(number).padStart(2, "0")}T09:00:00+09:00`;
const row = (name, memo = null) => ({ name, memo });
const read = (items, list, groups = []) =>
  draftFromReading({ items, groups }, list);
// 行に出る文（目に斜線の印が付く行は、後ろに「＊」）
const notes = (draft, list) => {
  const plan = planOf(draft, list);
  return allItems(draft).map((item) => {
    const note = noteOf(item, plan);
    return note && `${note.text}${note.hidden ? "＊" : ""}`;
  });
};
const selected = (draft) => allItems(draft).map((item) => item.selected);
// 登録で送る中身。使う項目のIDと、新しく足す項目の名前
const sent = (draft, list) => {
  const plan = planOf(draft, list);
  const { items, groups } = toPayload(draft, plan);
  return {
    uses: reuseBody(plan).item_ids,
    adds: [...groups.flatMap((group) => group.items), ...items].map(
      ({ name }) => name,
    ),
  };
};

const shopping = listOf([
  listed(1, "卵"),
  listed(2, "牛乳", { checked: true, at: day(20) }),
  listed(3, "麦茶", { hidden: true }),
  listed(4, "しょうゆ"),
]);
const memo = [
  row("食パン", "6枚"),
  row("牛乳"),
  row("卵"),
  row("麦茶"),
  row("しょうゆ", "減塩"),
  row("のり"),
  row("のり"),
];

test("リストにある項目は外して始め、状態ごとの印を出す。名前だけ同じ項目は選んだまま知らせる（SC-22-8）", () => {
  const draft = read(memo, shopping);
  assert.deepEqual(notes(draft, shopping), [
    null,
    "リストにあります（チェック済み）",
    "リストにあります",
    "リストにあります（隠した項目）＊",
    "同じ名前の項目があります",
    null,
    "写真に2つあります",
  ]);
  assert.deepEqual(selected(draft), [
    true,
    false,
    false,
    false,
    true,
    true,
    false,
  ]);
});

test("リストにある行は、選ぶと登録でどうなるかの文に変わり、そのとおりに送る（D-307）", () => {
  let draft = read(memo, shopping);
  for (const item of allItems(draft)) {
    if (!item.selected) draft = toggleItem(draft, item.id);
  }
  assert.deepEqual(notes(draft, shopping), [
    null,
    "チェックを外して追加します",
    "もう1件追加します",
    "再表示して追加します＊",
    "同じ名前の項目があります",
    null,
    // 写真の中だけの重複は、選んでも文を変えない
    "写真に2つあります",
  ]);
  const plan = planOf(draft, shopping);
  assert.deepEqual(reuseBody(plan), {
    item_ids: [2, 3],
    item_last_checked_ats: [day(20), null],
    unhide_item_ids: [3],
  });
  assert.deepEqual(toPayload(draft, plan), {
    items: [
      row("食パン", "6枚"),
      row("卵"),
      row("しょうゆ", "減塩"),
      row("のり"),
      row("のり"),
    ],
    groups: [],
  });
});

test("くり返し使うリストがオフなら、チェック済みの項目は使わずにもう1件足す。隠した項目は使う（D-307）", () => {
  const list = { ...shopping, recurring: false };
  const draft = [2, 4].reduce(toggleItem, read(memo, list));
  assert.deepEqual(notes(draft, list).slice(1, 4), [
    "もう1件追加します",
    "リストにあります",
    "再表示して追加します＊",
  ]);
  assert.deepEqual(sent(draft, list).uses, [3]);
  assert.ok(sent(draft, list).adds.includes("牛乳"));
});

test("同じ項目かは名前とメモで見て、グループは見ない。全角と半角などの違いは同じと見る（D-307）", () => {
  const list = listOf([
    { ...listed(1, "ミルク"), group_id: 7 },
    { ...listed(2, "ﾗｯﾌﾟ", { memo: "大" }), group_id: null },
  ]);
  const draft = read([row("ラップ", "大"), row("ラップ", "小")], list, [
    { name: "飲み物", items: [row("みるく")] },
  ]);
  assert.deepEqual(notes(draft, list), [
    "リストにあります",
    "リストにあります",
    "同じ名前の項目があります",
  ]);
});

test("今ある項目は1回の登録で1つずつ使い、足りない行は新しく足す。選ぶ順番では変わらない（D-307）", () => {
  const list = listOf([listed(2, "牛乳", { checked: true, at: day(20) })]);
  const draft = read([], list, [
    { name: "朝食", items: [row("牛乳")] },
    { name: "夕食", items: [row("牛乳")] },
  ]);
  const [morning, evening] = allItems(draft).map((item) => item.id);
  const forward = [morning, evening].reduce(toggleItem, draft);
  const backward = [evening, morning].reduce(toggleItem, draft);
  const expected = ["チェックを外して追加します", "もう1件追加します"];
  assert.deepEqual(notes(forward, list), expected);
  assert.deepEqual(notes(backward, list), expected);
  assert.deepEqual(sent(forward, list), { uses: [2], adds: ["牛乳"] });
  assert.deepEqual(sent(backward, list), sent(forward, list));
  // 下の行だけを選ぶと、その行が使う。上の行も選ぶと、文が入れ替わる
  const only = toggleItem(draft, evening);
  assert.deepEqual(notes(only, list), [
    "リストにあります（チェック済み）",
    "チェックを外して追加します",
  ]);
  // 並べ替えると、上の行から当て直す
  const moved = moveItem(forward, morning, draft.groups[1].id, 1);
  assert.deepEqual(
    allItems(moved).map((item) => item.id),
    [evening, morning],
  );
  assert.deepEqual(notes(moved, list), expected);
});

test("使う順は、チェック済み → 隠した項目。同じ状態なら最後にチェックしたもの、それも同じなら先に並ぶもの（D-307）", () => {
  const list = listOf([
    listed(1, "牛乳", { hidden: true }),
    listed(2, "牛乳", { hidden: true }),
    listed(3, "牛乳", { checked: true, at: day(10) }),
    listed(4, "牛乳", { hidden: true, checked: true, at: day(25) }),
    listed(5, "牛乳", { checked: true, at: day(20) }),
    listed(6, "牛乳"),
  ]);
  const draft = read(Array(6).fill(row("牛乳")), list);
  const all = allItems(draft).reduce(
    (current, item) => toggleItem(current, item.id),
    draft,
  );
  assert.deepEqual(sent(all, list), { uses: [5, 3, 4, 1, 2], adds: ["牛乳"] });
  // 見えていて未チェックの項目があれば、選ぶ前の印はそれを先に出す
  assert.equal(notes(draft, list)[0], "リストにあります");
});

test("まとめて選ぶ操作は、リストにある行を選ばず、手で選んだ行も外さない（SC-22-7）", () => {
  const draft = read(memo, shopping);
  const { marks } = planOf(draft, shopping);
  const cleared = applyBulkAction(draft, "clear", marks);
  assert.equal(bulkActionOf(cleared, marks), "select-unique");
  const chosen = applyBulkAction(
    toggleItem(cleared, 2),
    "select-unique",
    marks,
  );
  assert.deepEqual(selected(chosen), [
    true,
    true,
    false,
    false,
    true,
    true,
    false,
  ]);
  // リストにある行だけのグループには、丸を出さない
  assert.equal(selectionOf([allItems(draft)[1]], marks), null);
  // リストにある行だけなら、まとめて選ぶボタンも出さない。1件ずつ選んだ後は「選択を解除」
  const eggs = read([row("卵")], shopping);
  assert.equal(bulkActionOf(eggs, planOf(eggs, shopping).marks), null);
  assert.equal(
    bulkActionOf(toggleItem(eggs, 1), planOf(eggs, shopping).marks),
    "clear",
  );
});

test("項目を直して印が変わった行は、その印の始めの状態に戻す（SC-22-8）", () => {
  const edit = (draft, id, changes) =>
    resetChanged(
      draft,
      mapItems(draft, (item) =>
        item.id === id ? { ...item, ...changes } : item,
      ),
      shopping,
    );
  const draft = read([row("牛乳"), row("豆腐")], shopping);
  const changed = edit(draft, 1, { memo: "2本" });
  assert.deepEqual(notes(changed, shopping), [
    "同じ名前の項目があります",
    null,
  ]);
  assert.deepEqual(selected(changed), [true, true]);
  const listedNow = edit(changed, 2, { name: "たまご" });
  assert.deepEqual(selected(listedNow), [true, true]);
  assert.deepEqual(selected(edit(listedNow, 2, { name: "卵" })), [true, false]);
});

test("ほかのメンバーの変更が届いたら印を付け直し、印が変わった行だけを始めの状態に戻す（SC-22-8）", () => {
  const draft = [2, 3, 1].reduce(toggleItem, read(memo, shopping));
  assert.deepEqual(selected(draft).slice(0, 4), [false, true, true, false]);
  const changed = (items) => {
    const after = listOf(
      shopping.items
        .map((item) => ({ ...item, ...items[item.id] }))
        .filter((item) => !items[item.id]?.gone),
    );
    return [resetForList(draft, shopping, after), after];
  };

  // 牛乳が先に戻されて未チェックになった。選んでいた牛乳だけが外れ、ほかの行はそのまま
  const [returned, listAfter] = changed({ 2: { is_checked: false } });
  assert.deepEqual(selected(returned).slice(0, 4), [false, false, true, false]);
  assert.equal(notes(returned, listAfter)[1], "リストにあります");

  // D-280：牛乳がもう一度買われた。チェック済みのままでも外し、選び直せば新しい日時で送る
  const [bought, boughtList] = changed({ 2: { last_checked_at: day(31) } });
  assert.equal(selected(bought)[1], false);
  assert.deepEqual(
    reuseBody(planOf(toggleItem(bought, 2), boughtList)).item_last_checked_ats,
    [day(31)],
  );

  // 卵が消された。重複でなくなるので選び、印は消える
  const [removed, removedList] = changed({ 1: { gone: true } });
  assert.equal(notes(removed, removedList)[2], null);
  assert.equal(selected(removed)[2], true);

  // 関係のない変更では、何も変えない
  const [same] = changed({ 4: { memo: "濃口" } });
  assert.deepEqual(selected(same), selected(draft));
});

test("自分のチェックが保存できて日時が替わっただけなら選んだままにし、保存できた日時を送る（D-280）", () => {
  const shown = "2026-12-31T10:00:00.000Z";
  const saved = "2026-12-31T19:00:01+09:00";
  const before = listOf([listed(21, "牛乳", { checked: true, at: shown })]);
  const draft = toggleItem(read([row("牛乳")], before), 1);
  rememberSavedCheck(21, shown, saved);
  const after = listOf([listed(21, "牛乳", { checked: true, at: saved })]);
  assert.deepEqual(selected(resetForList(draft, before, after)), [true]);
  // 一覧へ反映する前に送っても、保存できた日時になる
  assert.deepEqual(reuseBody(planOf(draft, before)), {
    item_ids: [21],
    item_last_checked_ats: [saved],
    unhide_item_ids: [],
  });
});

test("保存できなかったチェックの項目は、使う項目として送らない（D-280）", () => {
  const shown = "2026-12-31T11:00:00.000Z";
  const list = listOf([listed(22, "牛乳", { checked: true, at: shown })]);
  const draft = toggleItem(read([row("牛乳")], list), 1);
  rememberFailedCheck(22, shown);
  const plan = planOf(draft, list);
  assert.deepEqual(reuseBody(plan).item_ids, []);
  // 代わりに新しく足すこともしない
  assert.deepEqual(toPayload(draft, plan), { items: [], groups: [] });
});

test("グループの見出しの文は、同じ名前（完全一致）のグループがあるときだけ出す（SC-22-8）", () => {
  const list = listOf([], {
    groups: [
      { name: "食品", is_hidden: false },
      { name: "掃除用品", is_hidden: true },
    ],
  });
  const note = (...args) => groupNoteOf(...args).join("");
  assert.equal(note("食品", list), "今あるグループに追加");
  assert.equal(note("掃除用品", list), "隠したグループを再表示して追加");
  assert.equal(note("食品 ", list), "");
  assert.equal(note("食品", null), "");
});

test("選んだ項目がどれも今ある項目を使うグループは、作らない", () => {
  const draft = read([], shopping, [
    { name: "冷蔵庫", items: [row("牛乳")] },
    { name: "朝食", items: [row("食パン")] },
  ]);
  const chosen = toggleItem(draft, allItems(draft)[0].id);
  assert.deepEqual(toPayload(chosen, planOf(chosen, shopping)).groups, [
    { name: "朝食", items: [row("食パン")] },
  ]);
});
