import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { allItems, moveItem, removeItem, mapItems } =
  await import("../src/features/lists/previewDraft.ts");
const {
  addItem,
  applyBulkAction,
  bulkActionOf,
  draftFromReading: fromReading,
  isSameDraft,
  resetChanged: resetWith,
  selectionOf,
  toPayload,
  toggleGroup,
  toggleItem,
} = await import("../src/features/photo-reading/reviewDraft.ts");
const { marksOf, planOf } =
  await import("../src/features/photo-reading/reviewMarks.ts");
// ここでは新しいリストを作るとき（比べるリストがない）だけを確かめる。今あるリストへの追加は reviewMarks.test.mjs
const draftFromReading = (reading) => fromReading(reading, null);
const resetChanged = (before, after) => resetWith(before, after, null);
const marks = (target) => marksOf(target, null);
const copies = (target) =>
  [...marks(target)].map(([id, { count }]) => [id, count]);
const payload = (target) => toPayload(target, planOf(target, null));

const item = (name, memo = null) => ({ name, memo });
// 番号は、グループ・中の項目・グループに入れない項目の順：
// 1 掃除 / 2〜4 スポンジ×3 / 5 食パン（6枚） / 6 のり / 7 のり
const reading = {
  groups: [
    {
      name: "掃除",
      items: [item("スポンジ"), item("スポンジ"), item("スポンジ")],
    },
  ],
  items: [item("食パン", "6枚"), item("のり"), item("のり")],
};
const draft = draftFromReading(reading);
const selectedIds = (target) =>
  allItems(target)
    .filter((candidate) => candidate.selected)
    .map((candidate) => candidate.id);
// 一覧で名前・メモを直したのと同じ
const edit = (target, id, changes) =>
  resetChanged(
    target,
    mapItems(target, (candidate) =>
      candidate.id === id ? { ...candidate, ...changes } : candidate,
    ),
  );

test("写真の中の同じ項目は、2つ目からを重複と見て外しておく（SC-22-8）", () => {
  assert.deepEqual(
    allItems(draft).map((candidate) => candidate.id),
    [2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(copies(draft), [
    [3, 3],
    [4, 3],
    [7, 2],
  ]);
  assert.deepEqual(selectedIds(draft), [2, 5, 6]);
});

test("同じ項目かは、グループ・名前・メモで見分ける。全角と半角などの違いは同じと見る（D-284・D-307）", () => {
  const mixed = draftFromReading({
    groups: [{ name: "台所", items: [item("牛乳")] }],
    items: [
      item("牛乳"),
      item("牛乳", "低脂肪"),
      item("ﾗｯﾌﾟ"),
      item("ラップ"),
      item("らっぷ"),
    ],
  });
  assert.deepEqual(copies(mixed), [
    [6, 3],
    [7, 3],
  ]);
});

test("直して重複でなくなった行は選び、重複になった行は外す（SC-22-8）", () => {
  const renamed = edit(draft, 7, { name: "のり（韓国）" });
  assert.deepEqual([...marks(renamed).keys()], [3, 4]);
  assert.deepEqual(selectedIds(renamed), [2, 5, 6, 7]);
  // 元の名前に戻すと、また外れる
  assert.deepEqual(selectedIds(edit(renamed, 7, { name: "のり" })), [2, 5, 6]);
  // メモだけを変えても同じ
  assert.deepEqual(selectedIds(edit(draft, 7, { memo: "韓国" })), [2, 5, 6, 7]);
});

test("1つ目を消すと、次の行が重複でなくなって選ばれる", () => {
  const removed = resetChanged(draft, removeItem(draft, 2));
  assert.equal(marks(removed).has(3), false);
  assert.equal(marks(removed).get(4).count, 2);
  assert.deepEqual(selectedIds(removed), [3, 5, 6]);
});

test("重複かどうかが変わらない行は、選んだかどうかを変えない", () => {
  // 自分で選んだ重複（4）と、自分で外した行（5）
  const chosen = toggleItem(toggleItem(draft, 4), 5);
  assert.deepEqual(selectedIds(chosen), [2, 4, 6]);
  // 3 が別の名前になると、4 の「写真にnつあります」の数だけが変わる
  const renamed = edit(chosen, 3, { name: "ブラシ" });
  assert.equal(marks(renamed).get(4).count, 2);
  assert.deepEqual(selectedIds(renamed), [2, 3, 4, 6]);
});

test("グループの丸は、重複でない行をまとめて選ぶ・外す（D-307）", () => {
  const duplicates = marks(draft);
  const cleared = toggleGroup(draft, 1, duplicates);
  assert.deepEqual(selectedIds(cleared), [5, 6]);
  // 自分で選んだ重複だけのときは「一部」。もう一度押すと重複でない行を選び、自分で選んだ重複は外さない
  const some = toggleItem(cleared, 3);
  assert.equal(selectionOf(some.groups[0].items, duplicates), "some");
  const all = toggleGroup(some, 1, duplicates);
  assert.deepEqual(selectedIds(all), [2, 3, 5, 6]);
  assert.equal(selectionOf(all.groups[0].items, duplicates), "all");
  assert.equal(selectionOf(cleared.groups[0].items, duplicates), "none");
  // 選べる項目がないグループには、丸を出さない
  assert.equal(selectionOf([], duplicates), null);
});

test("まとめて選ぶボタンは、重複があれば「重複以外を選択」（SC-22-7）", () => {
  const duplicates = marks(draft);
  assert.equal(bulkActionOf(draft, duplicates), "clear");
  const cleared = applyBulkAction(toggleItem(draft, 3), "clear", duplicates);
  assert.deepEqual(selectedIds(cleared), []);
  assert.equal(bulkActionOf(cleared, duplicates), "select-unique");
  assert.deepEqual(
    selectedIds(applyBulkAction(cleared, "select-unique", duplicates)),
    [2, 5, 6],
  );
});

test("重複がなければ「すべて選択」。項目が1件もなければボタンを出さない", () => {
  const plain = draftFromReading({ groups: [], items: [item("卵")] });
  const none = new Map();
  assert.equal(bulkActionOf(plain, none), "clear");
  assert.equal(bulkActionOf(toggleItem(plain, 1), none), "select-all");
  assert.equal(
    bulkActionOf(draftFromReading({ groups: [], items: [] }), none),
    null,
  );
});

test("手で足した項目は、グループか一覧の最後に選んで並べる。写真にもある項目は外しておく（SC-22-9）", () => {
  const added = resetChanged(draft, addItem(draft, null, item("切手", "84円")));
  assert.deepEqual(added.ungrouped.at(-1), {
    id: 8,
    name: "切手",
    memo: "84円",
    selected: true,
  });
  const inGroup = resetChanged(added, addItem(added, 1, item("バケツ")));
  assert.deepEqual(
    inGroup.groups[0].items.map(({ id, name }) => [id, name]).at(-1),
    [9, "バケツ"],
  );
  const again = resetChanged(added, addItem(added, null, item("のり")));
  assert.equal(again.ungrouped.at(-1).selected, false);
});

test("番号は、グループの番号とも重ねない", () => {
  const empty = draftFromReading({
    groups: [{ name: "あとで", items: [] }],
    items: [],
  });
  assert.equal(addItem(empty, 1, item("卵")).groups[0].items[0].id, 2);
});

test("送るのは選んだ項目だけ。一覧の並びのとおりに送り、選んだ項目のないグループは作らない（SC-22-10）", () => {
  assert.deepEqual(payload(draft), {
    items: [item("食パン", "6枚"), item("のり")],
    groups: [{ name: "掃除", items: [item("スポンジ")] }],
  });
  const duplicates = marks(draft);
  const cleared = applyBulkAction(draft, "clear", duplicates);
  // 選ぶ順番を変えても、送る並びは同じ（D-307）
  const forward = [5, 6, 7].reduce(toggleItem, cleared);
  const backward = [7, 6, 5].reduce(toggleItem, cleared);
  const expected = {
    items: [item("食パン", "6枚"), item("のり"), item("のり")],
    groups: [],
  };
  assert.deepEqual(payload(forward), expected);
  assert.deepEqual(payload(backward), expected);
  // 動かした後は、動かした後の並びとグループで送る
  assert.deepEqual(payload(moveItem(draft, 5, 1, 0)), {
    items: [item("のり")],
    groups: [
      { name: "掃除", items: [item("食パン", "6枚"), item("スポンジ")] },
    ],
  });
});

test("「くわしく読む」で消える変更があるか：名前・メモ・並び・選んだかどうか・足した・消したで変わり、元に戻せば同じ", () => {
  const reading = {
    items: [item("食パン", "6枚"), item("のり")],
    groups: [{ name: "掃除", items: [item("スポンジ")] }],
  };
  const original = draftFromReading(reading);
  assert.ok(isSameDraft(original, draftFromReading(reading)));

  const [sponge, bread, nori] = allItems(original);
  const edit = (id, changes) =>
    mapItems(original, (each) =>
      each.id === id ? { ...each, ...changes } : each,
    );
  for (const changed of [
    edit(bread.id, { name: "パン" }),
    edit(bread.id, { memo: null }),
    toggleItem(original, nori.id),
    addItem(original, null, item("牛乳")),
    removeItem(original, sponge.id),
    { ...original, ungrouped: [nori, bread] },
    {
      ...original,
      groups: original.groups.map((group) => ({ ...group, name: "台所" })),
    },
  ])
    assert.ok(!isSameDraft(original, changed));

  assert.ok(
    isSameDraft(original, toggleItem(toggleItem(original, nori.id), nori.id)),
  );
});
