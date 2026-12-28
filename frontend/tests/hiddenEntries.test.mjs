import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { hiddenRows } = await import("../src/features/lists/hiddenEntries.ts");

const baby = { id: 1, name: "赤ちゃん用品" };
const food = { id: 2, name: "食品" };
const item = (id, group = null) => ({
  kind: "item",
  id,
  name: `項目${id}`,
  group,
});
const hiddenGroup = { kind: "group", id: 3, name: "冬物", items: [] };

// D-294：「すべて再表示」を出すのは、1つのグループに隠した項目が2件以上あるときだけ
test("同じグループの隠した項目が2件以上なら、見出しの下にまとめる", () => {
  const entries = [item(10, baby), item(11, baby), item(12, baby)];
  assert.deepEqual(hiddenRows(entries), [
    { kind: "section", ...baby, items: entries },
  ]);
});

test("1件だけのグループ・隠したグループ・グループに入っていない項目は、1行のまま", () => {
  const entries = [item(10, baby), item(20, food), hiddenGroup, item(30)];
  assert.deepEqual(hiddenRows(entries), entries);
});

test("グループに入っていない項目は、2件以上でもまとめない", () => {
  const entries = [item(30), item(31)];
  assert.deepEqual(hiddenRows(entries), entries);
});

test("リストの並びを変えず、グループごとに分ける", () => {
  const rows = hiddenRows([
    item(20, food),
    item(21, food),
    hiddenGroup,
    item(10, baby),
    item(11, baby),
    item(30),
  ]);
  assert.deepEqual(
    rows.map((row) =>
      row.kind === "section"
        ? [row.name, ...row.items.map((entry) => entry.id)]
        : row.id,
    ),
    [["食品", 20, 21], 3, ["赤ちゃん用品", 10, 11], 30],
  );
});

test("同じ名前のグループが並んでも、別のグループとして分ける", () => {
  const same = { id: 9, name: baby.name };
  const rows = hiddenRows([
    item(10, baby),
    item(11, baby),
    item(12, same),
    item(13, same),
  ]);
  assert.deepEqual(
    rows.map((row) => row.id),
    [baby.id, same.id],
  );
});

test("渡した一覧は書き換えない", () => {
  const entries = [item(10, baby), item(11, baby), item(12, baby)];
  hiddenRows(entries);
  assert.equal(hiddenRows(entries)[0].items.length, 3);
  assert.equal(entries.length, 3);
});
