import assert from "node:assert/strict";
import { test } from "node:test";

// 画面を開かずに確かめるため、menuFocus が使う window のイベントだけを持つ代わり
const listeners = {};
globalThis.window = {
  addEventListener(type, handler) {
    listeners[type] = handler;
  },
};
const { focusNextAfterRemoval, trackInputModality } =
  await import("../src/components/menuFocus.ts");
trackInputModality();

function fakeCard() {
  return {
    focused: false,
    focus() {
      this.focused = true;
    },
  };
}

test("指・マウスで消した後は、次のカードへカーソルを移さない（D-189。Safari では枠が出た）", () => {
  listeners.pointerdown({});
  const card = fakeCard();
  focusNextAfterRemoval(card);
  assert.equal(card.focused, false);
});

test("キーボードで消した後は、次のカードへカーソルを移す", () => {
  listeners.keydown({ key: "Enter" });
  const card = fakeCard();
  focusNextAfterRemoval(card);
  assert.equal(card.focused, true);
});

test("キーボードの後に指で押したら、また移さない", () => {
  listeners.keydown({ key: "Tab" });
  listeners.pointerdown({});
  const card = fakeCard();
  focusNextAfterRemoval(card);
  assert.equal(card.focused, false);
});

test("Cmd などとの組み合わせ（ほかのアプリへの切り替え）はキーボードの操作に数えない", () => {
  listeners.pointerdown({});
  listeners.keydown({ key: "Tab", metaKey: true });
  const card = fakeCard();
  focusNextAfterRemoval(card);
  assert.equal(card.focused, false);
});

test("移し先がないときは何もしない", () => {
  listeners.keydown({ key: "Enter" });
  assert.doesNotThrow(() => focusNextAfterRemoval(null));
  assert.doesNotThrow(() => focusNextAfterRemoval(undefined));
});
