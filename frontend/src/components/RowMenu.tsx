"use client";

import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { focusReopenedMenu, useInputModality } from "./menuFocus";
import { useDismiss } from "./useDismiss";
import { useMenuPlacement } from "./useMenuPlacement";

// D-190：左スワイプで並べるボタンの地の色（features/lists/SwipeDeleteLayer）。削除などは danger（赤）
export type RowSwipeTone = "brand" | "deep" | "muted" | "danger";

export type RowMenuItem = {
  key: string;
  label: ReactNode;
  icon: IconName;
  onSelect: () => void;
  // 削除など元に戻せない操作は赤い文字にする
  danger?: boolean;
  disabled?: boolean;
  // D-190：指の端末で、左スワイプの右端にも並べるときの見せ方（features/lists/SwipeDeleteRow の swipeActionsOf）。
  // label はアイコンの下に出す短い言葉（4文字まで）、ariaLabel は読み上げ（見える言葉を含める）
  swipe?: { label: string; ariaLabel: string; tone: RowSwipeTone };
};

type Props = {
  // 開くボタンの読み上げ（「Tシャツの操作」など）
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly RowMenuItem[];
  // 開くボタンの中身。ふだんは「…」
  trigger?: ReactNode;
  // 開くボタンの形（行の高さ・文字の大きさは画面ごとに違う）。押せる範囲は44px以上にする（D-73）
  triggerClassName?: string;
  // 開くボタンとメニューを囲む要素に足す形（行の右端に寄せる余白など）
  className?: string;
  disabled?: boolean;
  // D-190（利用者の指示）：指の端末では「…」を見せない（同じ操作を左スワイプのボタンに並べる行）。
  // 読み上げでは今までどおり押せるよう、ボタンは見えないだけにして残す
  hideOnTouch?: boolean;
};

/**
 * SC-07-10 ほか：行の右端の「…」で開くメニュー。項目はアイコンと文字で、削除は赤い文字。
 * 外を押す・Esc で閉じ、下に入りきらないときは上に開く（D-125）。リストの内容（SC-07）の項目・見出しと、
 * まとめて追加のプレビュー（SC-07-26、D-168）で同じものを使う。
 * 押したときに行の並べ替え（長押し）を始めない（data-no-drag、components/dragSensors）。
 * D-189（利用者の指示）：項目から開いたダイアログを「キャンセル」で閉じたら、親が open を true に戻してメニューを開き直す。
 * そのときは、選んだ項目へカーソルを戻す（SC-07 の「…」と同じ、D-73）。
 * D-190（利用者の指示）：SC-07・SC-20 の項目・見出しとまとめて追加のプレビューでは、指の端末で「…」を見せず（hideOnTouch）、
 * 項目を左スワイプのボタンに並べる（swipe）。パソコンは「…」のまま。
 */
export function RowMenu({
  label,
  open,
  onOpenChange,
  items,
  trigger = "…",
  triggerClassName = "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50",
  className = "",
  disabled = false,
  hideOnTouch = false,
}: Props) {
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useDismiss(container, open, close);
  useMenuPlacement(open, menu, container);
  useInputModality();
  // 最後に選んだ項目。「…」を押して開いたときは使わず、親が開き直したときだけカーソルを戻す
  const reopenFocusKey = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const key = reopenFocusKey.current;
    reopenFocusKey.current = null;
    if (key === null) return;
    // 確認（ConfirmDialog）は自分の effect で閉じ、閉じるときに開く前の場所へカーソルを戻そうとするので、その後で移す。
    // D-189：項目へ移すのはキーボードで操作していたときだけ。指・マウスではメニューそのものに置き、枠の線を出さない
    const frame = requestAnimationFrame(() => {
      focusReopenedMenu(
        menu.current,
        menu.current?.querySelector<HTMLElement>(
          `[data-row-menu-item="${key}"]`,
        ),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    // D-190：指の端末で「…」を見せないときは、行の幅を取らないよう右上に重ね、ボタンは読み上げだけに残す
    <div
      ref={container}
      data-no-drag
      className={`relative ${hideOnTouch ? "pointer-coarse:absolute pointer-coarse:top-0 pointer-coarse:right-0" : ""} ${className}`}
    >
      <button
        type="button"
        aria-label={label}
        // D-134：開いている間に一覧の下の空きを押しても、メニューを閉じるだけにする（AddItemRow）
        data-menu-trigger
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => {
          reopenFocusKey.current = null;
          onOpenChange(!open);
        }}
        // sr-only の幅1pxより min-w-11 などが勝つと、見えない44pxのボタンが行の右外へはみ出して画面が横に広がるので、最小の大きさも外す
        className={`${triggerClassName} ${hideOnTouch ? "pointer-coarse:sr-only pointer-coarse:min-h-0 pointer-coarse:min-w-0" : ""}`}
      >
        {trigger}
      </button>
      {open && (
        // D-172：いちばん長い「よく使うグループに保存」が1行に収まる幅（一覧のカードの「…」と同じ w-64）
        <ul
          ref={menu}
          id={menuId}
          tabIndex={-1}
          className="absolute right-0 z-10 mt-1 w-64 menu py-1 font-normal outline-none data-up:bottom-full data-up:mt-0 data-up:mb-1"
        >
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                disabled={item.disabled}
                data-row-menu-item={item.key}
                onClick={() => {
                  reopenFocusKey.current = item.key;
                  onOpenChange(false);
                  item.onSelect();
                }}
                className={`flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left press disabled:opacity-50 ${item.danger ? "text-danger" : ""}`}
              >
                <Icon
                  name={item.icon}
                  className={item.danger ? "size-5" : "size-5 text-muted"}
                />
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
