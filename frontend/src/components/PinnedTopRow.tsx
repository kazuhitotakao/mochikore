"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { scrollToTop } from "@/lib/scrollToTop";

type Props = {
  // 左端の「←」
  back: ReactNode;
  // 「←」の右の空きに置くもの（カテゴリーなどの印）。見出しの文字を出している間は隠す
  middle?: ReactNode;
  // 右端に置くもの（「…」・スイッチ）
  end?: ReactNode;
  // 見出し（h1）の id と文字。見出しがこの行の下に隠れたら、「←」の右に文字を1行で出す。
  // 幅のない画面（SC-09 のスイッチ）では渡さない
  heading?: { id: string; title: string };
  // 並べ方と上下の余白。上に残る前の位置を今までと変えないよう、余白（padding）と負の余白（margin）を組にする
  className: string;
  // D-193：まとめ表示（SC-20）のように、行の下にも上に残る見出し（z-20）があるときは、それより手前に重ねる
  // （「…」のメニューが見出しの下に隠れないように。分割表示の境界線（z-30）よりも手前）
  raised?: boolean;
};

/**
 * 共通2・D-154（利用者の指示）：「←」の行を、スクロールしても画面の上に残す（SC-07・SC-09・SC-10・SC-11）。
 * D-193（利用者の指示）で「←」のあるすべての画面に広げた（見出しだけの画面は PageTopRow、SC-16・SC-20 は直接使う）。
 * 見出しが行の下に隠れたら、「←」の右（印の場所）に見出しの文字を出す（iPhone のリマインダーと同じ）。
 * 地の色と下の線は、上に残っている間だけ付ける（残る前は、上下の余白に重ねたボタンの押せる範囲が見出しに
 * かかっているので、地で見出しを隠さないため）
 */
export function PinnedTopRow({
  back,
  middle,
  end,
  heading,
  className,
  raised = false,
}: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const [titleShown, setTitleShown] = useState(false);
  const headingId = heading?.id;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const target = row;
    let frame = 0;
    // 位置は同じ数え方（getBoundingClientRect）どうしで比べる。iPhone でキーボードが出ている間は、数え方の基準が
    // 画面全体から見えている範囲に変わるが、比べる2つが同じ基準なので結果は変わらない
    function measure() {
      frame = 0;
      const rowRect = target.getBoundingClientRect();
      // 元の位置は画面の上端より下にあるので、上端に着いていれば上に残っている
      setStuck(window.scrollY > 0 && rowRect.top < 1);
      const headingElement = headingId
        ? document.getElementById(headingId)
        : null;
      // D-193：見出しを表示していないとき（まとめ表示の分割表示では、見出しを行の中に出す）は、行に見出しを出さない
      setTitleShown(
        headingElement !== null &&
          headingElement.getClientRects().length > 0 &&
          headingElement.getBoundingClientRect().bottom <= rowRect.bottom,
      );
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [headingId]);

  return (
    <div
      ref={rowRef}
      // D-277：追加欄の候補を、この行に重ねて出さないための印（AddItemRow の suggestionsTopLimit）
      data-top-row
      className={`sticky top-0 ${raised ? "z-40" : "z-20"} -mx-5 flex gap-3 px-5 ${
        stuck ? "bg-background shadow-[0_1px_0_var(--color-line)]" : ""
      } ${className}`}
    >
      {back}
      {/* 印と見出しの文字を同じ場所に重ね、入れ替わっても行の高さを変えない。
          入れ替えはすぐに行う（少しずつ入れ替えると、半分透けた2つが重なって、実機ではにじんで見える。利用者の報告） */}
      <div className="relative grid min-h-11 min-w-0 flex-1 items-center">
        {stuck && (
          // D-156（利用者の指示）：上に残っている間は、行の真ん中（見出しの文字・印の場所）を押すと先頭へ戻る
          // （iPhone の画面のいちばん上を押したときと同じ）。押せる範囲は「←」の丸と同じ高さ（44px）。
          // 文字は上に重ねて描き、押す操作だけこのボタンが受ける
          <button
            type="button"
            aria-label="先頭へ戻る"
            onClick={scrollToTop}
            className="absolute inset-0 rounded-lg press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          />
        )}
        {middle && (
          <div
            className={`relative [grid-area:1/1] min-w-0 ${
              titleShown || stuck ? "pointer-events-none" : ""
            } ${titleShown ? "opacity-0" : ""}`}
          >
            {middle}
          </div>
        )}
        {heading && (
          // 見出し（h1）と同じ文字なので、読み上げでは読まない
          <p
            aria-hidden="true"
            className={`pointer-events-none relative [grid-area:1/1] min-w-0 truncate font-medium ${
              titleShown ? "" : "opacity-0"
            }`}
          >
            {heading.title}
          </p>
        )}
      </div>
      {end}
    </div>
  );
}
