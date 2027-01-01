import { useCallback, useEffect, useRef } from "react";

/**
 * 登録する前に直す一覧（PreviewList）を持つダイアログの Esc。行を動かしている間の Esc は並べ替えだけを、行の「…」を
 * 開いている間の Esc はメニューだけを取りやめ、ダイアログは閉じない（D-165・D-168）。
 * 並べ替え（dnd-kit）とメニュー（RowMenu）は Esc を受けると自分で取りやめ、ダイアログの cancel はその後に同じ処理の中で
 * 届くので、そのころには「何も開いていない」ように見える。そこで、押した時点の様子を覚えておく。
 * 返す onDraggingChange は PreviewList に渡し、isRowEscape はダイアログの cancel で、行の側が受けた Esc かを確かめる
 */
export function useRowEscape(menuOpen: boolean) {
  const dragging = useRef(false);
  const menu = useRef(false);
  useEffect(() => {
    menu.current = menuOpen;
  }, [menuOpen]);
  const handledByRow = useRef(false);

  // マウスで動かしている間はカーソルがダイアログの外（body）にあることがあるので、window で先に受ける
  useEffect(() => {
    function rememberEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (!dragging.current && !menu.current) return;
      handledByRow.current = true;
      window.setTimeout(() => {
        handledByRow.current = false;
      }, 0);
    }
    window.addEventListener("keydown", rememberEscape, true);
    return () => window.removeEventListener("keydown", rememberEscape, true);
  }, []);

  const onDraggingChange = useCallback((value: boolean) => {
    dragging.current = value;
  }, []);
  const isRowEscape = useCallback(() => handledByRow.current, []);

  return { onDraggingChange, isRowEscape };
}
