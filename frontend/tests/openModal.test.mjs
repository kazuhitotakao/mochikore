import assert from "node:assert/strict";
import { test } from "node:test";

// 画面を開かずに確かめるため、openModal が触る所だけを持つ代わり（window・document・ダイアログ・ボタン）
const windowListeners = { pointerdown: [], keydown: [] };
globalThis.window = {
  // 先に受けるもの（capture）を前に置く
  addEventListener(type, handler, capture = false) {
    if (capture) windowListeners[type].unshift(handler);
    else windowListeners[type].push(handler);
  },
};
function dispatch(type, event) {
  for (const handler of windowListeners[type]) handler(event);
}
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
    close() {
      this.open = false;
    },
    // 届いた cancel。画面の側（onCancel）は、いつも止めてから閉じるかを決める
    cancels: [],
    onCancel: (event) => event.preventDefault(),
    dispatchEvent(event) {
      this.cancels.push(event);
      this.onCancel(event);
      return !event.defaultPrevented;
    },
    // 閉じると画面から外すダイアログ（React が外す）。カーソルはどこにもなくなる
    unmount() {
      this.open = false;
      this.isConnected = false;
      document.activeElement = body;
    },
  };
}

// 押したキーを届け、ブラウザに任せなかった（止めた）かを返す
function pressKey(key, options = {}) {
  const event = {
    key,
    keyCode: 0,
    isComposing: false,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...options,
  };
  dispatch("keydown", event);
  return event.defaultPrevented;
}

// キーボードで開く：カーソルのあるボタンで Enter
function openByKeyboard(dialog, button) {
  document.activeElement = button;
  pressKey("Enter");
  openModal(dialog);
}

// 指・マウスで開く。Safari はボタンを押してもカーソルを移さない（focused で、カーソルが移った先を渡す）
function openByPointer(dialog, button, { focused = button } = {}) {
  dispatch("pointerdown", { target: button });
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
  dispatch("pointerdown", { target: menuItem });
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
  dispatch("pointerdown", { target: clicked });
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

// Chrome は、閉じるのを続けて止めると、次の Esc では止めさせずにダイアログを閉じる。画面は開いたつもりのままなので、
// 開き直せず、送信の失敗の理由も見えなくなった（SC-07-26・SC-08 で「…」を開いて Esc で閉じるのを3回くり返す、送信中に Esc を2回）
test("Esc を何回続けても、ブラウザには閉じさせず、毎回ダイアログに止められる cancel を届ける", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  for (let count = 1; count <= 5; count += 1) {
    assert.equal(pressKey("Escape"), true);
    assert.equal(dialog.cancels.length, count);
    assert.equal(dialog.cancels[count - 1].type, "cancel");
    assert.equal(dialog.cancels[count - 1].cancelable, true);
    assert.equal(dialog.open, true);
  }
  dialog.unmount();
});

test("cancel を止めないダイアログは、Esc で閉じる（ブラウザと同じ）", () => {
  const dialog = fakeDialog();
  dialog.onCancel = () => {};
  openModal(dialog);
  pressKey("Escape");
  assert.equal(dialog.open, false);
});

test("重ねて開いたダイアログは、いちばん上にだけ cancel を届ける", () => {
  const outer = fakeDialog();
  const inner = fakeDialog();
  openModal(outer);
  openModal(inner);
  pressKey("Escape");
  assert.deepEqual([outer.cancels.length, inner.cancels.length], [0, 1]);
  inner.unmount();
  pressKey("Escape");
  assert.deepEqual([outer.cancels.length, inner.cancels.length], [1, 1]);
  outer.unmount();
});

test("中の欄や一覧が受けた Esc（カテゴリーの一覧など）・変換中の Esc・ほかのキーは、ダイアログに届けない", () => {
  const dialog = fakeDialog();
  openModal(dialog);
  pressKey("Escape", { defaultPrevented: true });
  pressKey("Escape", { isComposing: true });
  pressKey("Escape", { keyCode: 229 });
  pressKey("Enter");
  assert.equal(dialog.cancels.length, 0);
  dialog.unmount();
});

test("ダイアログを開いていないときの Esc は、ブラウザに任せる", () => {
  assert.equal(pressKey("Escape"), false);
});
