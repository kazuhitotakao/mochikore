import assert from "node:assert/strict";
import { test } from "node:test";
import { repeatItemVisibility } from "../src/features/lists/repeatItemVisibility.ts";

const items = [
  { name: "牛乳", group: "スーパー", is_repeating: true },
  { name: "卵", group: null, is_repeating: true },
  { name: "ケーキ", group: "スーパー", is_repeating: false },
  { name: "着替え", group: "保育園セット", is_repeating: true },
  { name: "タオル", group: "保育園セット", is_repeating: true },
];
const groupOf = (item) => item.group;

test("繰り返し項目が入っているグループの見出しは、全項目が繰り返しのときだけ隠す", () => {
  const visibility = repeatItemVisibility(items, groupOf, true);

  assert.equal(visibility.itemCount, 4);
  assert.deepEqual(
    items.filter((item) => !visibility.isHidden(item)),
    [items[2]],
  );
  assert.equal(visibility.hiddenSections.has("保育園セット"), true);
  assert.equal(visibility.hiddenSections.has("スーパー"), false);
  assert.equal(visibility.hiddenSections.has("空のグループ"), false);
});

test("↻で表示に戻すと、項目と見出しを元の順番で表示できる", () => {
  const visibility = repeatItemVisibility(items, groupOf, false);
  assert.deepEqual(
    items.filter((item) => !visibility.isHidden(item)),
    items,
  );
  assert.equal(visibility.hiddenSections.size, 0);
});
