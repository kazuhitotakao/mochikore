"use client";

import { useEffect } from "react";

// 最後の操作がキーボードだったか。指・マウスで押したら false に戻す
let keyboardInput = false;
let tracking = false;

/** キーと指・マウスの操作を見始める（画面に1組だけ）。ふだんは useInputModality から呼ぶ。テストでは直接呼ぶ */
export function trackInputModality() {
  if (tracking) return;
  tracking = true;
  window.addEventListener(
    "keydown",
    (event) => {
      // Cmd・Ctrl・Alt との組み合わせ（ほかのアプリへの切り替えなど）は、画面の中を動くキーではないので数えない
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      keyboardInput = true;
    },
    true,
  );
  window.addEventListener(
    "pointerdown",
    () => {
      keyboardInput = false;
    },
    true,
  );
}

/** メニューを開く部品で呼び、最後の操作がキーボードか指・マウスかを覚え始める（画面に1組だけ） */
export function useInputModality() {
  useEffect(trackInputModality, []);
}

/**
 * D-189：開き直したメニュー（「…」から開いたダイアログ・確認を閉じて戻ったとき、詳細メニューを切り替えたとき）のカーソルの置き場所。
 * キーボードで操作していたときだけ押した項目へ移し、枠の線で場所を示す。指・マウスで操作していたときはメニューそのものに置き、
 * 枠の線を出さない（ダイアログの openModal と同じ、D-143）。Safari はボタンを押してもカーソルを移さないので、後からコードで
 * 項目へ移すと、指で押しただけでも項目に四角い枠が出て不自然に見えた（利用者の報告）。
 * menu には tabIndex={-1} と outline-none を付けておく。Tab では最初の項目へ移れる。
 */
export function focusReopenedMenu(
  menu: HTMLElement | null,
  item: HTMLElement | null | undefined,
) {
  if (keyboardInput && item) item.focus();
  else menu?.focus({ preventScroll: true });
}

/**
 * D-189：「…」から選んだ操作を終えた後（確認で削除した後など）に、「…」のボタンへカーソルを戻すのは、
 * キーボードで操作していたときだけ。指・マウスでは移さない。Safari ではコードで移すと、指で押しただけでも
 * 「…」に四角い枠が出て、カーソルが当たったように見えた（利用者の報告。項目を全部削除した後）
 */
export function focusMenuButton(button: HTMLElement | null | undefined) {
  if (keyboardInput) button?.focus();
}

/**
 * D-189：一覧のカード・行を消した後（削除・抜ける・非表示・戻す）に、次のカードへカーソルを移すのは、
 * キーボードで操作していたときだけ。指・マウスでは移さない。Safari ではコードで移すと、指で押しただけでも
 * 次のカードに四角い枠が出て、カーソルが当たったように見えた（利用者の報告。自分のリスト一覧でリストを削除した後）
 */
export function focusNextAfterRemoval(target: HTMLElement | null | undefined) {
  if (keyboardInput) target?.focus();
}
