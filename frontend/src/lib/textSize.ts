// D-135・D-153：持ち物の文字の大きさ（小・中・大）。選んだ大きさは、この端末のブラウザに覚える（サーバーには保存しない）。
// D-153（利用者の指示）：1段ずつ大きくし、小＝16px・行44px（ふつうの文字と同じ）、中（初め）＝18px・52px、大＝20px・60px にした。
// リストの内容（SC-07）とまとめ表示（SC-20）は別に選ぶ。<html> の data-text-size（リストの内容）と
// data-combined-text-size（まとめ表示）に付け、見た目は globals.css の large:（中・大）・xlarge:（大）で変える。
// このファイルはサーバーでも読む（layout.tsx）ので、ブラウザの機能を使う処理は置かない。
export type TextSize = "small" | "medium" | "large";
export type TextSizeTarget = "list" | "combined";

export const TEXT_SIZES: readonly TextSize[] = ["small", "medium", "large"];
export const DEFAULT_TEXT_SIZE: TextSize = "medium";
export const TEXT_SIZE_KEYS: Record<TextSizeTarget, string> = {
  list: "mochikore:text-size:list",
  combined: "mochikore:text-size:combined",
};
export const TEXT_SIZE_ATTRIBUTES: Record<TextSizeTarget, string> = {
  list: "data-text-size",
  combined: "data-combined-text-size",
};
// D-135 の頃に覚えた値（小14px・中16px・大18px）。見た目が変わらないよう、大は新しい中として引き継ぎ、
// 小は新しい小（いちばん近い大きさ）にする。中は覚えていない（初めのまま）ので、新しい初め（中）になる。
// 大きさを選び直したら消す
export const LEGACY_TEXT_SIZE_KEY = "mochikore:text-size";
// D-126 のコンパクト表示（オン＝"1"）を覚えている端末は、小で始める。大きさを選び直したら消す
export const LEGACY_COMPACT_KEY = "mochikore:compact-display";

function isTextSize(value: string | null): value is TextSize {
  return value === "small" || value === "medium" || value === "large";
}

/**
 * 覚えた値から大きさを決める。まとめ表示は D-153 で分けたので、前の値は引き継がず初め（中）から始める。
 */
export function textSizeFrom(
  target: TextSizeTarget,
  stored: string | null,
  legacy: string | null,
  legacyCompact: string | null,
): TextSize {
  if (isTextSize(stored)) return stored;
  if (target === "combined") return DEFAULT_TEXT_SIZE;
  if (legacy === "large") return "medium";
  if (legacy === "small" || legacyCompact === "1") return "small";
  return DEFAULT_TEXT_SIZE;
}

/**
 * ページの最初（<head>）で動かす文。React が動く前に覚えた値を読んで印を付け、開いたときから選んだ大きさで描く
 * （後から付けると、読み込みのたびに行の高さが変わって見える）。印の初めの値（中）は layout.tsx が <html> に付けておく。
 * この時点では lib/deviceMemory.ts を使えないので、ここだけ localStorage を直接読む。読めないときは何もしない（中）。
 * 決め方は textSizeFrom と同じにする。
 */
export const TEXT_SIZE_SCRIPT = `(function(){try{var s=localStorage,d=document.documentElement;function ok(v){return v==="small"||v==="medium"||v==="large"}var l=s.getItem(${JSON.stringify(TEXT_SIZE_KEYS.list)});if(!ok(l)){var o=s.getItem(${JSON.stringify(LEGACY_TEXT_SIZE_KEY)});l=o==="large"?"medium":o==="small"||s.getItem(${JSON.stringify(LEGACY_COMPACT_KEY)})==="1"?"small":"medium"}var c=s.getItem(${JSON.stringify(TEXT_SIZE_KEYS.combined)});if(!ok(c))c="medium";d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.list)},l);d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.combined)},c)}catch(e){}})()`;
