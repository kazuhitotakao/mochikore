"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { rectsFollowVisibleAreaHere } from "@/lib/screenKeyboard";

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
  // D-155：スマホで入力している間。キーボードが出ていても、見えている範囲の上に行を出す（右端の「入力を完了」を押せるように）
  followVisibleArea?: boolean;
};

/**
 * 共通2・D-154（利用者の指示）：「←」の行を、スクロールしても画面の上に残す（SC-07・SC-09・SC-10・SC-11）。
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
  followVisibleArea = false,
}: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const [titleShown, setTitleShown] = useState(false);
  const headingId = heading?.id;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const target = row;
    const viewport = window.visualViewport;
    let frame = 0;
    // 見えている範囲に合わせて下へずらした量（キーボードが出ていないときは0）
    let shift = 0;
    // 位置は同じ数え方（getBoundingClientRect）どうしで比べる。iPhone でキーボードが出ている間は、数え方の基準が
    // 画面全体から見えている範囲に変わるが、比べる2つが同じ基準なので結果は変わらない
    function measure() {
      frame = 0;
      let rowRect = target.getBoundingClientRect();
      const top = rowRect.top - shift;
      // D-155：iPhone はキーボードが出ている間に画面が動くと、見えている範囲だけが画面全体の中で下へずれる（offsetTop）。
      // sticky は画面全体の上端に残るので、そのままでは行が見えている範囲の上に隠れる。ずれた分だけ下げて見せる。
      // 見えている範囲の上端は、端末の座標の決まりに合わせる（getBoundingClientRect と同じ基準、D-134）
      const visibleTop =
        followVisibleArea && viewport
          ? rectsFollowVisibleAreaHere(viewport)
            ? 0
            : viewport.offsetTop
          : 0;
      const nextShift = followVisibleArea ? Math.max(0, visibleTop - top) : 0;
      if (Math.abs(nextShift - shift) >= 0.5) {
        shift = nextShift;
        target.style.transform = shift ? `translateY(${shift}px)` : "";
        rowRect = target.getBoundingClientRect();
      }
      // 元の位置は画面の上端より下にあるので、上端に着いていれば上に残っている
      setStuck(window.scrollY > 0 && top < 1);
      const headingElement = headingId
        ? document.getElementById(headingId)
        : null;
      setTitleShown(
        headingElement !== null &&
          headingElement.getBoundingClientRect().bottom <= rowRect.bottom,
      );
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    if (followVisibleArea) {
      viewport?.addEventListener("scroll", schedule);
      viewport?.addEventListener("resize", schedule);
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      viewport?.removeEventListener("resize", schedule);
      target.style.transform = "";
    };
  }, [headingId, followVisibleArea]);

  return (
    <div
      ref={rowRef}
      className={`sticky top-0 z-20 -mx-5 flex gap-3 px-5 ${
        stuck ? "bg-background shadow-[0_1px_0_var(--color-line)]" : ""
      } ${className}`}
    >
      {back}
      {/* 印と見出しの文字を同じ場所に重ね、入れ替わっても行の高さを変えない */}
      <div className="grid min-h-9 min-w-0 flex-1 items-center">
        {middle && (
          <div
            className={`[grid-area:1/1] min-w-0 transition-opacity duration-150 motion-reduce:transition-none ${
              titleShown ? "pointer-events-none opacity-0" : ""
            }`}
          >
            {middle}
          </div>
        )}
        {heading && (
          // 見出し（h1）と同じ文字なので、読み上げでは読まない
          <p
            aria-hidden="true"
            className={`pointer-events-none [grid-area:1/1] min-w-0 truncate font-medium transition-opacity duration-150 motion-reduce:transition-none ${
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
