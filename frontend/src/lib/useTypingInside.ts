"use client";

import { useEffect, useState, type RefObject } from "react";

function isTextField(element: Element | null): element is HTMLElement {
  return (
    (element instanceof HTMLInputElement && element.type === "text") ||
    element instanceof HTMLTextAreaElement
  );
}

/**
 * D-155：指で操作する端末で、container の中の文字の入力欄（持ち物の追加欄・名前とメモの編集・グループ名）に
 * カーソルがある間だけ true。ダイアログの中の入力欄は数えない（「…」から開いたダイアログを閉じないため）。
 * iPhone の Safari は、カーソルのある欄を消したとき（Enter で確定・空の Enter で閉じる）に focusout を出さないので、
 * キーボードの出入り（visualViewport の大きさ）でも読み直す（D-134 の帯と同じ）
 */
export function useTypingInside(
  container: RefObject<HTMLElement | null>,
  enabled = true,
): boolean {
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const touch = window.matchMedia("(pointer: coarse)");
    const viewport = window.visualViewport;
    function update() {
      const active = document.activeElement;
      setTyping(
        touch.matches &&
          isTextField(active) &&
          active.closest("dialog") === null &&
          container.current?.contains(active) === true,
      );
    }
    // カーソルが外れた瞬間は、次の行き先がまだ決まっていないので、描き直しの前に読み直す
    function updateLater() {
      requestAnimationFrame(update);
    }
    update();
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", updateLater);
    viewport?.addEventListener("resize", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", updateLater);
      viewport?.removeEventListener("resize", update);
    };
  }, [container, enabled]);

  return enabled && typing;
}
