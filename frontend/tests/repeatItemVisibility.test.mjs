import assert from "node:assert/strict";
import { test } from "node:test";
import { repeatItemVisibility } from "../src/features/lists/repeatItemVisibility.ts";

const items = [
  { name: "牛乳", group: "スーパー", is_repeating: true },
  { name: "卵", group: null, is_repeating: true },
  { name: "ケーキ", group: "スーパー", is_repeating: false },
  { name: "着替え", group: "保育園セット", is_repeating: false },
  { name: "タオル", group: "保育園セット", is_repeating: true },
];
const isInRepeatGroup = (item) => item.group === "保育園セット";

test("同じ切り替えで繰り返しグループの中身と個別設定の項目を隠す", () => {
  const { individualCount, isHidden } = repeatItemVisibility(
    items,
    isInRepeatGroup,
    true,
  );
  assert.equal(individualCount, 2);
  assert.deepEqual(
    items.filter((item) => !isHidden(item)),
    [items[2]],
  );

  const shown = repeatItemVisibility(items, isInRepeatGroup, false);
  assert.deepEqual(
    items.filter((item) => !shown.isHidden(item)),
    items,
  );
});

test("繰り返しグループがなくても未分類の個別設定を隠せる", () => {
  const { individualCount, isHidden } = repeatItemVisibility(
    [items[1], items[2]],
    () => false,
    true,
  );
  assert.equal(individualCount, 1);
  assert.equal(isHidden(items[1]), true);
  assert.equal(isHidden(items[2]), false);
});
