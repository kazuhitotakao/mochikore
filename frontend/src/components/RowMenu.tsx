"use client";

import { useCallback, useId, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { useDismiss } from "./useDismiss";
import { useMenuPlacement } from "./useMenuPlacement";

export type RowMenuItem = {
  key: string;
  label: ReactNode;
  icon: IconName;
  onSelect: () => void;
  // 削除など元に戻せない操作は赤い文字にする
  danger?: boolean;
  disabled?: boolean;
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
};

/**
 * SC-07-10 ほか：行の右端の「…」で開くメニュー。項目はアイコンと文字で、削除は赤い文字。
 * 外を押す・Esc で閉じ、下に入りきらないときは上に開く（D-125）。リストの内容（SC-07）の項目・見出しと、
 * まとめて追加のプレビュー（SC-07-26、D-168）で同じものを使う。
 * 押したときに行の並べ替え（長押し）を始めない（data-no-drag、components/dragSensors）。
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
}: Props) {
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useDismiss(container, open, close);
  useMenuPlacement(open, menu, container);

  return (
    <div ref={container} data-no-drag className={`relative ${className}`}>
      <button
        type="button"
        aria-label={label}
        // D-134：開いている間に一覧の下の空きを押しても、メニューを閉じるだけにする（AddItemRow）
        data-menu-trigger
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        // D-172：いちばん長い「よく使うグループに保存」が1行に収まる幅（一覧のカードの「…」と同じ w-64）
        <ul
          ref={menu}
          id={menuId}
          className="absolute right-0 z-10 mt-1 w-64 menu py-1 font-normal data-up:bottom-full data-up:mt-0 data-up:mb-1"
        >
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                disabled={item.disabled}
                onClick={() => {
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
