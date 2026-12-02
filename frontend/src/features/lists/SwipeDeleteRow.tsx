"use client";

import { useRef, useState, type ReactNode } from "react";
import { SwipeDeleteLayer } from "./SwipeDeleteLayer";
import { useSwipeToDelete } from "./useSwipeToDelete";

type Props = {
  // この行が開いている行か。開けるのは1行だけなので、親が持つ
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 名前の入力中・メニューを開いている間・並べ替えの保存中・ドラッグ中などは横に引かない
  disabled: boolean;
  // 赤い「削除」の読み上げ（「Tシャツを削除」など）
  label: string;
  onDelete: () => void;
  // 行全体（赤い「削除」と中身を囲む要素）に足す形
  className?: string;
  // 横にずらす中身に足す形
  contentClassName?: string;
  children: ReactNode;
};

/**
 * D-105：スマホで行を左にスワイプすると右端に赤い「削除」を出し、長く引いて離したらそのまま削除する。
 * リストの内容（SC-07）の項目・見出しと、まとめて追加のプレビュー（SC-07-26、D-168）で同じものを使う。
 * 行の中身だけを横にずらし、並べ替えの位置（外側の transform）とは分ける
 */
export function SwipeDeleteRow({
  open,
  onOpenChange,
  disabled,
  label,
  onDelete,
  className = "",
  contentClassName = "",
  children,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const swipe = useSwipeToDelete({
    container,
    disabled,
    open,
    onOpenChange,
    onDelete,
  });

  return (
    <div
      ref={container}
      className={`relative ${swipe.offset < 0 ? "overflow-hidden" : ""} ${className}`}
    >
      <SwipeDeleteLayer
        visible={swipe.offset < 0}
        open={swipe.isOpen}
        label={label}
        // 消す前に閉じる（削除に失敗して行が残ったとき・確認で「キャンセル」を押したときに、開いたままにしない）
        onDelete={() => {
          onOpenChange(false);
          onDelete();
        }}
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
  return { setSwipeOpenKey, swipeProps };
}

/** D-105：グループを中の項目ごと削除するときの確認の文（SC-07 の見出しのスワイプと、まとめて追加のプレビューで共通） */
export function groupDeleteMessage(name: string, itemCount: number): string {
  return itemCount === 0
    ? `「${name}」を削除しますか？元に戻せません。`
    : `「${name}」と中の項目（${itemCount}件）を削除しますか？元に戻せません。`;
}
