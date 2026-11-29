// D-135：持ち物の文字の大きさ（小・中・大）。選んだ大きさは、この端末のブラウザに覚える（サーバーには保存しない）。
// 小・大の間は <html> に data-text-size を付け、見た目は globals.css の dense:（小）・large:（大）で変える。中は何も付けない。
// このファイルはサーバーでも読む（layout.tsx）ので、ブラウザの機能を使う処理は置かない。
export type TextSize = "small" | "medium" | "large";

export const TEXT_SIZES: readonly TextSize[] = ["small", "medium", "large"];
export const TEXT_SIZE_KEY = "mochikore:text-size";
export const TEXT_SIZE_ATTRIBUTE = "data-text-size";
// D-126 のコンパクト表示（オン＝"1"）を覚えている端末は、小で始める。大きさを選び直したら消す
export const LEGACY_COMPACT_KEY = "mochikore:compact-display";

export function textSizeFrom(
  stored: string | null,
  legacyCompact: string | null,
): TextSize {
  if (stored === "small" || stored === "medium" || stored === "large") {
    return stored;
  }
  return legacyCompact === "1" ? "small" : "medium";
}

/**
 * ページの最初（<head>）で動かす文。React が動く前に覚えた値を読んで印を付け、開いたときから選んだ大きさで描く
 * （後から付けると、読み込みのたびに行の高さが変わって見える）。
 * この時点では lib/deviceMemory.ts を使えないので、ここだけ localStorage を直接読む。読めないときは何もしない（中）。
 */
export const TEXT_SIZE_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(TEXT_SIZE_KEY)});if(s!=="small"&&s!=="large"&&s!=="medium"){s=localStorage.getItem(${JSON.stringify(LEGACY_COMPACT_KEY)})==="1"?"small":"medium"}if(s!=="medium")document.documentElement.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTE)},s)}catch(e){}})()`;
