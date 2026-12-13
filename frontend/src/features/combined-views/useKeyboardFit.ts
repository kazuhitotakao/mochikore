"use client";

import { useEffect, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import {
  expectedVisibleHeight,
  isScreenKeyboardOpen,
  isTextField,
} from "@/lib/screenKeyboard";
import { SPLIT_MIN_PANE_PX } from "./useCombinedLayout";

// 境界線の帯の高さ（SplitDivider の h-7）
const DIVIDER_PX = 28;
// カーソルを置いてから、前にキーボードが出ていたときの見えている高さで先に縮めておく長さ。これを過ぎても出なければ戻す
const PREDICT_MS = 1000;

/** 上下とも出したままにするのに要る高さ。開いているリストは最小の高さ（160px）、たたんだリストは見出しの高さ */
function neededHeight(area: HTMLElement | null): number {
  if (!area) return SPLIT_MIN_PANE_PX * 2;
  return [...area.querySelectorAll<HTMLElement>("[data-split-pane]")].reduce(
    (sum, pane) =>
      sum +
      (pane.hasAttribute("data-collapsed")
        ? (pane.querySelector<HTMLElement>("[data-split-head]")?.offsetHeight ??
          0)
        : SPLIT_MIN_PANE_PX),
    0,
  );
}

/**
 * D-125：分割表示の間、画面のキーボードが出たら、上下のリストをキーボードの上の見えている範囲に収める。
 * iPhone の Safari などはキーボードが出ても画面の高さが変わらないので、見えている範囲（visualViewport）に
 * 画面（root、position: fixed）の位置と高さを合わせる（CSS 変数 --split-viewport-top・--split-viewport-height）。
 * その範囲で上下とも最小の高さ（たたんだリストは見出しの高さ）を取れないときは、入力中のリスト（data-split-pane）の番号を返し、そのリストだけを広げる
 * （もう一方は使う側で見出しだけにたたむ、D-134）。
 * キーボードを閉じたら元に戻す。覚えている表示方法・比率は変えず、部品も作り直さない（入力中の文字を残す）。
 * D-134（2026-11-30、利用者の報告）：iPhone の Safari はキーボードが出きってから大きさを知らせるので、待つと出きった瞬間に
 * 上下が一気に縮んでちらつく。指の端末で文字の欄にカーソルが入ったら、前にキーボードが出ていたときの見えている高さで先に縮め、
 * 届いたら合わせ直す。
 * 閉じるときも同じで、Safari は閉じきってから知らせる。文字の欄からカーソルが外れたら、知らせを待たずに元へ戻す
 * （待つと、閉じる間じゅう上下とも細く縮んだ画面が出て、閉じきった瞬間にもう一度変わる）。
 * 画面の高さと「どちらを広げるか」は同じコマで変える。高さだけ先に変えると、上下とも細く縮んだ画面が1コマ出て
 * 「パパッ」と2回変わって見える（利用者の報告）。
 * D-233：合わせている間は root に data-keyboard-fit を置き、画面の下の「よく使う項目から追加」の帯を CSS で隠す
 * （React の描き直しを待つと、帯の分だけ上下の高さがもう一度変わる）。
 */
export function useKeyboardFit(
  active: boolean,
  root: RefObject<HTMLElement | null>,
  area: RefObject<HTMLElement | null>,
): number | null {
  const [expandedPane, setExpandedPane] = useState<number | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    const rootElement = root.current;
    if (!active || !viewport || !rootElement) return;
    let frame: number | null = null;
    let focusedAt = -Infinity;
    let predictTimer = 0;
    const touch = window.matchMedia("(pointer: coarse)");

    const release = () => {
      rootElement.style.removeProperty("--split-viewport-top");
      rootElement.style.removeProperty("--split-viewport-height");
      rootElement.removeAttribute("data-keyboard-fit");
    };

    // 広げるリストは、高さを変えたのと同じコマで描き直す（描き直しが次のコマに回ると、途中の画面が1コマ出る）。
    // ここは requestAnimationFrame の中なので、flushSync を使える
    let shownPane: number | null = null;
    const expand = (pane: number | null) => {
      if (pane === shownPane) return;
      shownPane = pane;
      flushSync(() => setExpandedPane(pane));
    };

    const update = () => {
      frame = null;
      const expected = expectedVisibleHeight();
      const focused = document.activeElement;
      const typing = isTextField(focused);
      // キーボードがまだ出ていても、文字の欄からカーソルが外れたら閉じる途中なので、閉じたものとして扱う
      const open = isScreenKeyboardOpen(viewport) && typing;
      const predicting =
        !open &&
        expected > 0 &&
        touch.matches &&
        typing &&
        rootElement.contains(focused) &&
        performance.now() - focusedAt < PREDICT_MS;
      if (!open && !predicting) {
        release();
        expand(null);
        return;
      }
      rootElement.style.setProperty(
        "--split-viewport-top",
        `${viewport.offsetTop}px`,
      );
      rootElement.style.setProperty(
        "--split-viewport-height",
        `${open ? viewport.height : expected}px`,
      );
      // D-233：画面の下の「よく使う項目から追加」の帯は、高さを変えるのと同じコマで CSS で隠す
      rootElement.setAttribute("data-keyboard-fit", "");
      // 高さを合わせた後の、上下に使える高さ（読むときに配置を計算し直す）
      const areaElement = area.current;
      const room = (areaElement?.clientHeight ?? 0) - DIVIDER_PX;
      if (room >= neededHeight(areaElement)) {
        expand(null);
        return;
      }
      const pane = focused.closest<HTMLElement>("[data-split-pane]");
      expand(pane ? Number(pane.dataset.splitPane) : null);
    };

    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(update);
    };

    // 入力欄を移ったときも、広げるリストを選び直す。キーボードが出る前なら先に縮め、出なければ戻す
    const onFocusIn = () => {
      focusedAt = performance.now();
      schedule();
      window.clearTimeout(predictTimer);
      predictTimer = window.setTimeout(schedule, PREDICT_MS + 50);
    };

    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", schedule);
    schedule();
    return () => {
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", schedule);
      window.clearTimeout(predictTimer);
      if (frame !== null) cancelAnimationFrame(frame);
      release();
      setExpandedPane(null);
    };
  }, [active, root, area]);

  return expandedPane;
}
