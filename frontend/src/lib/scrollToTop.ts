"use client";

import { useEffect, useState } from "react";

/**
 * D-156（利用者の指示）：ページのいちばん上（先頭）へ戻る。動きを減らす設定の端末では、なめらかに動かさずにすぐ戻る
 */
export function scrollToTop() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
}

/**
 * D-156：画面の高さの半分より下へスクロールしている間だけ true（「先頭へ」を出す目安）。
 * スクロールの知らせは多いので、1コマに1回だけ読む
 */
export function useScrolledDown(): boolean {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let frame = 0;
    function measure() {
      frame = 0;
      setScrolled(window.scrollY > window.innerHeight / 2);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return scrolled;
}
