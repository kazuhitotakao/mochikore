import assert from "node:assert/strict";
import { test } from "node:test";
import { splitLastCharacter } from "../src/features/lists/nameSplit.ts";

test("名前を、最後の1文字とその前に分ける（D-268）", () => {
  assert.deepEqual(splitLastCharacter("牛乳"), ["牛", "乳"]);
  assert.deepEqual(splitLastCharacter("卵"), ["", "卵"]);
  assert.deepEqual(splitLastCharacter("milk 2"), ["milk ", "2"]);
  assert.deepEqual(splitLastCharacter(""), ["", ""]);
});

test("絵文字や濁点を重ねた文字は、途中で切らずに見た目の1文字で分ける", () => {
  assert.deepEqual(splitLastCharacter("おやつ👨‍👩‍👧"), ["おやつ", "👨‍👩‍👧"]);
  // 「か」＋重ねる濁点（U+3099）
  assert.deepEqual(splitLastCharacter("はか\u3099"), ["は", "か\u3099"]);
});

test("分けた2つをつなぐと元の名前に戻る", () => {
  for (const name of ["子ども用の歯みがき粉", "（スマホ幅）", "A", "🍎🍌"]) {
    assert.equal(splitLastCharacter(name).join(""), name);
  }
});
