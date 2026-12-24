"use client";

import { useRef, useState, type ReactNode } from "react";
import type { RowMenuItem } from "@/components/RowMenu";
import { SwipeDeleteLayer, type SwipeAction } from "./SwipeDeleteLayer";
import { SWIPE_ACTION_WIDTH, useSwipeToDelete } from "./useSwipeToDelete";

type Props = {
  // この行が開いている行か。開けるのは1行だけなので、親が持つ
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 名前の入力中・メニューを開いている間・並べ替えの保存中・ドラッグ中などは横に引かない
  disabled: boolean;
  // D-190：右端に並べるボタン。右端（最後）は、長く引いて離したときにもする操作（削除）
  actions: readonly SwipeAction[];
  // 行全体（右端のボタンと中身を囲む要素）に足す形
  className?: string;
  // 横にずらす中身に足す形
  contentClassName?: string;
  children: ReactNode;
};

/**
 * D-105：スマホで行を左にスワイプすると右端に赤い「削除」を出し、長く引いて離したらそのまま削除する。
 * D-190（利用者の指示）：指の端末では行の「…」を出さず、「…」の操作を全部ボタンにして右端に並べる（削除は右端の赤）。
 * リストの内容（SC-07）の項目・見出しと、まとめて追加のプレビュー（SC-07-26、D-168）で同じものを使う。
 * 行の中身だけを横にずらし、並べ替えの位置（外側の transform）とは分ける
 */
export function SwipeDeleteRow({
  open,
  onOpenChange,
  disabled,
  actions,
  className = "",
  contentClassName = "",
  children,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const swipe = useSwipeToDelete({
    container,
    disabled,
    actionsWidth: actions.length * SWIPE_ACTION_WIDTH,
    open,
    onOpenChange,
    onLongPull: () => actions.at(-1)?.onSelect?.(),
  });

  return (
    <div
      ref={container}
      className={`relative ${swipe.offset < 0 ? "overflow-hidden" : ""} ${className}`}
    >
      <SwipeDeleteLayer
        visible={swipe.offset < 0}
        open={swipe.isOpen}
        offset={swipe.offset}
        longPull={swipe.longPull}
        swiping={swipe.swiping}
        actions={actions}
        // 操作の前に閉じる（削除に失敗して行が残ったとき・確認で「キャンセル」を押したときに、開いたまま残さない）
        onClose={() => onOpenChange(false)}
      />
      <div
        {...swipe.handlers}
        style={
          swipe.offset < 0
            ? { transform: `translateX(${swipe.offset}px)` }
            : undefined
        }
        className={`relative ${swipe.swiping ? "" : "transition-transform duration-200"} ${contentClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * D-190：行の「…」のメニューの項目のうち、スワイプにも並べるもの（swipe があるもの）を右端のボタンにする。
 * 「…」とスワイプで同じ操作を別々に書かない（D-168）。ダイアログを「キャンセル」で閉じたときに「…」を開き直す（D-189）のは
 * 「…」から開いたときだけ（指の端末では「…」を出さないため）なので、呼ぶ側はスワイプ用に開き直さない項目を作って渡す
 */
export function swipeActionsOf(items: readonly RowMenuItem[]): SwipeAction[] {
  return items.flatMap((item) =>
    item.swipe
      ? [
          {
            key: item.key,
            label: item.swipe.label,
            ariaLabel: item.swipe.ariaLabel,
            icon: item.icon,
            tone: item.swipe.tone,
            onSelect: item.onSelect,
            disabled: item.disabled,
          },
        ]
      : [],
  );
}

/**
 * D-105：左スワイプで「削除」を出せるのは1行だけ。別の行を引いたら前の行は閉じる。
 * 行ごとに swipeProps(key) を渡す（SC-07 とまとめて追加のプレビューで共通、D-168）
 */
export function useSwipeOpenRow() {
  const [swipeOpenKey, setSwipeOpenKey] = useState<string | null>(null);
  function swipeProps(key: string) {
    return {
      swipeOpen: swipeOpenKey === key,
      onSwipeOpenChange: (open: boolean) =>
        setSwipeOpenKey((current) =>
          open ? key : current === key ? null : current,
        ),
    };
  }
  // どれかの行のボタンを開いている間は、画面の右下に浮かべた丸い「＋」を隠す（右端の「削除」に重なるため、D-269）
  return { setSwipeOpenKey, swipeProps, swipeOpen: swipeOpenKey !== null };
}

/** D-105：グループを中の項目ごと削除するときの確認の文（SC-07 の見出しのスワイプと、まとめて追加のプレビューで共通） */
export function groupDeleteMessage(name: string, itemCount: number): string[] {
  const question = `「${name}」を削除しますか？`;
  return itemCount === 0
    ? [question]
    : [question, `グループ内の項目（${itemCount}件）も削除されます。`];
}
