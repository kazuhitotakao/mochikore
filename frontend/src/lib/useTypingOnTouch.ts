import { useEffect, useState } from "react";
import { isScreenKeyboardOpen } from "./screenKeyboard";

/**
 * D-134・D-209：指で操作する端末で、文字の入力欄にカーソルがある間と、画面のキーボードが出ている間は true。
 * 画面の下に固定した帯（SC-07・SC-05）を隠し、キーボードの上に浮いて入力欄や一覧に重なるのを防ぐ。
 * キーボードが下がり切るまで出さないのは、iPhone では閉じかけの間、固定した帯が見えている範囲からずれて一覧の途中に描かれるため。
 * iPhone の Safari は、カーソルのある欄を消したとき（Enter で確定・空の Enter で閉じる）にカーソルが外れた合図（focusout）を
 * 出さないので、キーボードの出入り（visualViewport の大きさ）でも読み直す
 */
export function useTypingOnTouch(enabled = true): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const touch = window.matchMedia("(pointer: coarse)");
    const viewport = window.visualViewport;
    function update() {
      const active = document.activeElement;
      setTyping(
        touch.matches &&
          ((active instanceof HTMLInputElement &&
            (active.type === "text" || active.type === "search")) ||
            active instanceof HTMLTextAreaElement ||
            (viewport !== null && isScreenKeyboardOpen(viewport))),
      );
    }
    // カーソルが外れた瞬間は、次の行き先がまだ決まっていないので、描き直しの前に読み直す
    function updateLater() {
      requestAnimationFrame(update);
    }
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", updateLater);
    viewport?.addEventListener("resize", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", updateLater);
      viewport?.removeEventListener("resize", update);
    };
  }, [enabled]);
  return typing;
}
