import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { collapsedKeys, savedCollapsedIds, splitByMemory } =
  await import("../src/features/grouping/collapsedGroups.ts");

// D-300：項目を整理（SC-09）でたたんだ丸。保存してあるグループはIDで端末に覚え、新しい丸は画面の間だけ key で持つ
const groups = [
  { key: "g1", id: 1, name: "食品" },
  { key: "g2", id: 2, name: "日用品" },
  { key: "new1", id: null, name: "新しい丸" },
  { key: "new2", id: null, name: "もう1つ" },
];

test("たたんでいる丸は、覚えたIDと、まだ保存していない丸の key から決める", () => {
  assert.deepEqual(
    [...collapsedKeys(groups, new Set([2]), new Set(["new1"]))],
    ["g2", "new1"],
  );
});

test("何も覚えていなければ、どの丸も開いている", () => {
  assert.deepEqual([...collapsedKeys(groups, new Set(), new Set())], []);
});

test("下書きにない丸（消した・ほかのリスト）のIDと key は使わない", () => {
  assert.deepEqual(
    [...collapsedKeys(groups, new Set([9, 1]), new Set(["new9"]))],
    ["g1"],
  );
});

test("新しい丸の key と同じ数字のIDを覚えていても、新しい丸はたたまない", () => {
  // 「new1」の丸は、IDの 1 とは別のもの
  assert.deepEqual([...collapsedKeys(groups, new Set([1]), new Set())], ["g1"]);
});

test("たたむ・開く丸を、端末に覚えるものと画面の間だけ持つものに分ける", () => {
  assert.deepEqual(splitByMemory(groups, ["g1", "new2", "g2"]), {
    ids: [1, 2],
    unsaved: ["new2"],
  });
});

test("下書きにない key は、どちらにも入れない", () => {
  assert.deepEqual(splitByMemory(groups, ["g9", "new9"]), {
    ids: [],
    unsaved: [],
  });
});

test("保存できたら、たたんでいた新しい丸に付いたIDを覚える", () => {
  assert.deepEqual(
    savedCollapsedIds(new Set(["new1"]), { new1: 31, new2: 32 }),
    [31],
  );
});

test("保存した中にない丸（保存の前に消した）と、IDの形でない値は覚えない", () => {
  assert.deepEqual(
    savedCollapsedIds(new Set(["new1", "new2", "new3"]), {
      new1: 0,
      new2: "32",
    }),
    [],
  );
});

test("応答に key の対応がなければ（旧い応答）、何も覚えない", () => {
  assert.deepEqual(savedCollapsedIds(new Set(["new1"]), undefined), []);
});
