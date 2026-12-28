"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import type { MemberName } from "@/types/api";
import { MemberInitial } from "./MemberInitial";

// 吹き出しと画面・入れ物の端との間に空ける幅
const MARGIN_PX = 8;

type Props = {
  member: MemberName;
  // 吹き出しと読み上げの文（「パパが追加・編集」「ママがチェック」）
  label: string;
  // チェック欄の説明（aria-describedby）に使うID
  id?: string;
  // 丸の大きさ・頭文字の大きさ・行の中の位置（文字の大きさ 小・中・大に合わせて、使う側で決める）
  className?: string;
};

// 吹き出しを出せる左右の範囲。画面と、はみ出しを切る一番近い入れ物（まとめ表示の分割表示・横に並べた列）の重なり
function horizontalBounds(element: HTMLElement): {
  left: number;
  right: number;
} {
  let left = 0;
  let right = document.documentElement.clientWidth;
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (getComputedStyle(node).overflowX === "visible") continue;
    const rect = node.getBoundingClientRect();
    left = Math.max(left, rect.left);
    right = Math.min(right, rect.right);
    break;
  }
  return { left: left + MARGIN_PX, right: right - MARGIN_PX };
}

/**
 * D-268（利用者の指示）：共同編集の項目の行に出す、人ごとの色の頭文字の丸。行には丸だけを置いて高さを変えず、
 * 押すと小さな吹き出しで表示名と操作（「パパが追加・編集」「ママがチェック」）を見せる。外を押す・Esc で閉じる。
 * 項目名のすぐ右の文字の流れの中に置くので、押せる範囲（44px）は名前に重ねず右へ広げる。
 * 押しても項目名の編集を始めないよう、押した操作は外へ伝えない（行の長押しの並べ替え・左スワイプは今までどおり）
 */
export function MemberMark({ member, label, id, className = "" }: Props) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(container, open, close);
  // 下に入りきらないときは上に開く（「…」のメニューと同じ決まり、D-125）
  useMenuPlacement(open, popup, container);

  // 丸の真ん中にそろえ、画面・入れ物の端からはみ出す分だけ左右にずらす（表示する前に測る）。
  // 見た目だけをずらす left ではなく margin で置き場所そのものを動かす（下の「幅を持たせない」と同じ理由）
  useLayoutEffect(() => {
    const anchor = container.current;
    const element = bubble.current;
    if (!open || !anchor || !element) return;
    const bounds = horizontalBounds(anchor);
    const anchorRect = anchor.getBoundingClientRect();
    const center = anchorRect.left + anchorRect.width / 2;
    const width = element.getBoundingClientRect().width;
    const left = Math.max(
      bounds.left,
      Math.min(center - width / 2, bounds.right - width),
    );
    element.style.marginLeft = `${left - center}px`;
  }, [open, label]);

  return (
    <span
      ref={container}
      onClick={(event) => event.stopPropagation()}
      className={`relative inline-block ${className}`}
    >
      <button
        type="button"
        id={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        // 押せる範囲は44px四方（D-73）。左は名前との間まで、残りは右へ広げる。
        // D-291：文字の大きさが小は、隣の行と重ならないよう、高さを行と同じ40pxにする
        className="relative block size-full cursor-grab rounded-full after:absolute after:-inset-y-3 after:-right-5 after:-left-1 xsmall:after:-inset-y-2.75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <MemberInitial member={member} className="size-full" />
        <span className="sr-only">{label}</span>
      </button>
      {open && (
        // 丸の真ん中から下（入りきらなければ上）へ出す。文は丸の読み上げと同じなので、読み上げには出さない。
        // 見るだけのものなので押した操作は受けず、下に隠れた行・丸をそのまま押せるようにする（押すと外として閉じる）。
        // 幅を持たせない（w-0）：幅があると、丸の真ん中から吹き出しの幅ぶん右へ見えない箱が残り、
        // スマホ幅で画面の右端を越えてページが横に広がる（下に固定した帯もずれる）
        <span
          ref={popup}
          aria-hidden
          className="group/popup pointer-events-none absolute top-full left-1/2 z-10 block w-0 pt-2 data-up:top-auto data-up:bottom-full data-up:pt-0 data-up:pb-2"
        >
          <span
            ref={bubble}
            className="relative block w-max max-w-[min(18rem,calc(100vw-1rem))] menu px-3 py-1.5 text-sm leading-snug font-normal wrap-break-word whitespace-normal text-foreground"
          >
            {label}
          </span>
          {/* 吹き出しのしっぽ。丸の真ん中を指す */}
          <span className="absolute top-[3.5px] left-0 block size-2.5 -translate-x-1/2 rotate-45 border-t border-l border-line bg-white group-data-up/popup:top-auto group-data-up/popup:bottom-[3.5px] group-data-up/popup:rotate-225" />
        </span>
      )}
    </span>
  );
}
