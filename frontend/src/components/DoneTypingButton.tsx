"use client";

import { Icon } from "./Icon";

type Props = {
  className?: string;
};

/**
 * D-155（利用者の指示）：スマホで一覧の欄に入力している間、「←」の行の右端（「…」の場所）に出す「入力を完了」。
 * iPhone のリマインダーと同じく、押すと入力を確定してキーボードを閉じる。確定の仕方は欄の外を押したときと同じ
 * （追加欄は書いた分を足して閉じる・空なら閉じる、名前とメモの編集は保存する）なので、ここでは欄からカーソルを外すだけにする。
 * 見た目は「←」と同じ大きさ（36px）の深い緑の丸に白い ✓。押せる範囲は44px
 */
export function DoneTypingButton({ className = "" }: Props) {
  return (
    <button
      type="button"
      aria-label="入力を完了"
      onClick={() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      }}
      className={`group flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${className}`}
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-brand text-white shadow-[0_1px_3px_rgb(61_58_51/0.2)] transition-colors group-pressed:bg-press-brand group-pressed:duration-0">
        <Icon name="check" className="size-5" />
      </span>
    </button>
  );
}
