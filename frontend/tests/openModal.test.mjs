import assert from "node:assert/strict";
import { test } from "node:test";
import { openModal } from "../src/components/openModal.ts";

// 画面を開かずに確かめるため、openModal が触る所だけを持つダイアログの代わり
function fakeDialog() {
  return {
    open: false,
    tabIndex: 0,
    className: "m-auto rounded-2xl opacity-0",
    style: {},
    classList: { add() {} },
    showModal() {
      this.open = true;
    },
    focus() {
      this.focused = true;
    },
  };
}

test("ダイアログそのものにカーソルを置き、枠の線は出さない（D-143）", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  assert.equal(dialog.open, true);
  assert.equal(dialog.focused, true);
  assert.equal(dialog.tabIndex, -1);
  assert.equal(dialog.style.outline, "none");
});

test("開いた後に className が変わっても、枠の線は出ないまま（D-249 のチェックの履歴）", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  // 読み終わったときに React が className を差し替える（クラスで足した線の指定は消える）
  dialog.className = "m-auto rounded-2xl";
  assert.equal(dialog.style.outline, "none");
});

test("開いているダイアログには何もしない", () => {
  const dialog = fakeDialog();
  dialog.open = true;
  openModal(dialog);
  assert.equal(dialog.focused, undefined);
  assert.equal(dialog.style.outline, undefined);
});
