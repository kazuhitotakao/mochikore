import assert from "node:assert/strict";
import { test } from "node:test";
import {
  memberColorClass,
  memberInitial,
} from "../src/features/lists/memberColor.ts";

test("頭文字は表示名の最初の1文字（D-266）", () => {
  assert.equal(memberInitial("おかあさん"), "お");
  assert.equal(memberInitial("太郎"), "太");
  assert.equal(memberInitial("ch13-a"), "c");
  assert.equal(memberInitial(""), "");
});

test("絵文字や濁点を重ねた文字は、途中で切らずに見た目の1文字で取る", () => {
  assert.equal(memberInitial("👨‍👩‍👧かぞく"), "👨‍👩‍👧");
  // 「か」＋重ねる濁点（U+3099）
  assert.equal(memberInitial("か\u3099んこ"), "か\u3099");
});

test("色は番号ごとに違い、0〜5 の6色（D-266）", () => {
  const classes = [0, 1, 2, 3, 4, 5].map(memberColorClass);
  assert.equal(new Set(classes).size, 6);
  assert.equal(classes[0], "bg-member-1-soft text-member-1");
  assert.equal(classes[5], "bg-member-6-soft text-member-6");
});

test("番号が届かない・範囲の外のときは、色味のない4番目にする", () => {
  const fallback = memberColorClass(3);
  assert.equal(memberColorClass(undefined), fallback);
  assert.equal(memberColorClass(6), fallback);
  assert.equal(memberColorClass(-1), fallback);
  assert.equal(memberColorClass(1.5), fallback);
});
