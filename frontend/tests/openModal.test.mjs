import assert from "node:assert/strict";
import { test } from "node:test";

// 画面を開かずに確かめるため、openModal が触る所だけを持つ代わり（window・document・ダイアログ・ボタン）
const windowListeners = {};
globalThis.window = {
  addEventListener(type, handler) {
    windowListeners[type] = handler;
  },
};
const body = { isConnected: true };
globalThis.document = { body, activeElement: body };
// 後で行う処理（setTimeout・次の描画）は、ためておいて flush で順に行う
const later = [];
globalThis.setTimeout = (work) => later.push(work);
globalThis.requestAnimationFrame = (work) => later.push(work);
function flush() {
  while (later.length) later.shift()();
}

const { openModal } = await import("../src/components/openModal.ts");

function fakeButton() {
  return {
    isConnected: true,
    focusCount: 0,
    focus() {
      this.focusCount += 1;
      document.activeElement = this;
    },
    // 押した所から、押せるもの（自分）を探す
    closest() {
      return this;
    },
  };
}

function fakeDialog() {
  return {
    open: false,
    isConnected: true,
    tabIndex: 0,
    className: "m-auto rounded-2xl opacity-0",
    style: {},
    classList: { add() {} },
    showModal() {
      this.open = true;
    },
    focus() {
      this.focused = true;
      document.activeElement = this;
    },
    // 閉じると画面から外すダイアログ（React が外す）。カーソルはどこにもなくなる
    unmount() {
      this.open = false;
      this.isConnected = false;
      document.activeElement = body;
    },
  };
}

function pressKey(key) {
  windowListeners.keydown({ key });
}

// キーボードで開く：カーソルのあるボタンで Enter
function openByKeyboard(dialog, button) {
  document.activeElement = button;
  pressKey("Enter");
  openModal(dialog);
}

// 指・マウスで開く。Safari はボタンを押してもカーソルを移さない（focused で、カーソルが移った先を渡す）
function openByPointer(dialog, button, { focused = button } = {}) {
  windowListeners.pointerdown({ target: button });
  document.activeElement = focused;
  openModal(dialog);
}

test("ダイアログそのものにカーソルを置き、枠の線は出さない（D-143）", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  assert.equal(dialog.open, true);
  assert.equal(dialog.focused, true);
  assert.equal(dialog.tabIndex, -1);
  assert.equal(dialog.style.outline, "none");
  dialog.unmount();
});

test("開いた後に className が変わっても、枠の線は出ないまま（D-249 のチェックの履歴）", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  // 読み終わったときに React が className を差し替える（クラスで足した線の指定は消える）
  dialog.className = "m-auto rounded-2xl";
  assert.equal(dialog.style.outline, "none");
  dialog.unmount();
});

test("開いているダイアログには何もしない", () => {
  const dialog = fakeDialog();
  dialog.open = true;
  openModal(dialog);
  assert.equal(dialog.focused, undefined);
  assert.equal(dialog.style.outline, undefined);
});

test("Esc で閉じたら、開いた元のボタンへカーソルを戻す（キーボードで開いたとき、D-297）", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  openByKeyboard(dialog, button);
  pressKey("Escape");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, button);
});

test("マウスで開いたときも、Esc で閉じたら押したボタンへ戻す。押してもカーソルが移らない Safari でも戻す", () => {
  for (const focused of [undefined, body]) {
    const dialog = fakeDialog();
    const button = fakeButton();
    openByPointer(dialog, button, { focused });
    pressKey("Escape");
    dialog.unmount();
    flush();
    assert.equal(document.activeElement, button);
  }
});

test("Safari で、押したボタンの外側の枠（並べ替えできる行・外側のダイアログ）へカーソルが移っても、押したボタンへ戻す", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  const row = fakeButton();
  openByPointer(dialog, button, { focused: row });
  pressKey("Escape");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, button);
  assert.equal(row.focusCount, 0);
});

test("中のボタンが消えてカーソルがどこにもないときの Esc でも、開いた元へ戻す", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  openByKeyboard(dialog, button);
  document.activeElement = body;
  pressKey("Escape");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, button);
});

test("Esc を押しても閉じなかったとき（送信中・中のメニューだけを閉じた）は、カーソルを動かさない", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  openByKeyboard(dialog, button);
  pressKey("Escape");
  flush();
  assert.equal(document.activeElement, dialog);
  assert.equal(button.focusCount, 0);
  dialog.unmount();
});

test("Esc のほかのキーでは戻さない", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  openByKeyboard(dialog, button);
  pressKey("Enter");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, body);
});

test("閉じた後にもうカーソルが置かれていたら（「…」を開き直して選んだ項目に置いた、D-189）、動かさない", () => {
  const dialog = fakeDialog();
  const button = fakeButton();
  const menuItem = fakeButton();
  openByKeyboard(dialog, button);
  pressKey("Escape");
  dialog.unmount();
  menuItem.focus();
  flush();
  assert.equal(document.activeElement, menuItem);
  assert.equal(button.focusCount, 0);
});

test("開いた元がもう画面にないとき（「…」の項目から開いた）は、何もしない", () => {
  const dialog = fakeDialog();
  const menuItem = fakeButton();
  windowListeners.pointerdown({ target: menuItem });
  // 項目を選ぶとメニューが閉じ、押した項目は画面から外れる
  menuItem.isConnected = false;
  document.activeElement = body;
  openModal(dialog);
  pressKey("Escape");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, body);
  assert.equal(menuItem.focusCount, 0);
});

test("置いたまま開き直すダイアログ（確認）は、開くたびに開いた元を覚え直す", () => {
  const dialog = fakeDialog();
  const first = fakeButton();
  const second = fakeButton();
  openByKeyboard(dialog, first);
  // ブラウザの close() で閉じる（画面からは外さない）
  dialog.open = false;
  document.activeElement = body;
  openByKeyboard(dialog, second);
  pressKey("Escape");
  dialog.open = false;
  document.activeElement = body;
  flush();
  assert.equal(document.activeElement, second);
  assert.equal(first.focusCount, 0);
});

test("マウスで押した後にキーボードで別のボタンから開いたら、キーボードで開いた方へ戻す", () => {
  const dialog = fakeDialog();
  const clicked = fakeButton();
  const button = fakeButton();
  windowListeners.pointerdown({ target: clicked });
  pressKey("Tab");
  openByKeyboard(dialog, button);
  pressKey("Escape");
  dialog.unmount();
  flush();
  assert.equal(document.activeElement, button);
  assert.equal(clicked.focusCount, 0);
});

test("重ねて開いたダイアログは、Esc のたびに、いちばん上だけを閉じて1つずつ戻す", () => {
  const outer = fakeDialog();
  const inner = fakeDialog();
  const outerButton = fakeButton();
  const innerButton = fakeButton();
  openByKeyboard(outer, outerButton);
  openByKeyboard(inner, innerButton);
  pressKey("Escape");
  inner.unmount();
  flush();
  assert.equal(document.activeElement, innerButton);
  assert.equal(outerButton.focusCount, 0);
  pressKey("Escape");
  outer.unmount();
  flush();
  assert.equal(document.activeElement, outerButton);
});
