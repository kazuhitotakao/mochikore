// D-135・D-153：持ち物の文字の大きさは14・15・16・18・20px。通常のリストとまとめ表示で別に覚える。
// 以前の16・18・20pxの保存値は、同じ大きさを指す。
export const TEXT_SIZES = [
  "xsmall",
  "compact",
  "small",
  "medium",
  "large",
] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export type TextSizeTarget = "list" | "combined";

export const DEFAULT_TEXT_SIZE: TextSize = "small";
export const TEXT_SIZE_KEYS: Record<TextSizeTarget, string> = {
  list: "mochikore:text-size:list",
  combined: "mochikore:text-size:combined",
};
export const TEXT_SIZE_ATTRIBUTES: Record<TextSizeTarget, string> = {
  list: "data-text-size",
  combined: "data-combined-text-size",
};

// D-135 の共通設定で「大」を選んでいた端末は、通常のリストで同じ18pxを使う。
export const LEGACY_TEXT_SIZE_KEY = "mochikore:text-size";
// D-126 のコンパクト表示と D-135 の「小」は、どちらも新しい初期値と同じ16pxで始まる。
export const LEGACY_COMPACT_KEY = "mochikore:compact-display";

export function textSizeFrom(
  target: TextSizeTarget,
  stored: string | null,
  legacy: string | null,
): TextSize {
  const saved = TEXT_SIZES.find((size) => size === stored);
  if (saved) return saved;
  if (target === "list" && legacy === "large") return "medium";
  return DEFAULT_TEXT_SIZE;
}

/**
 * Reactより先に覚えた値を読み、開いたときから選んだ大きさで描く。
 * localStorageが読めないときは、layout.tsxが付けた初期値を使う。
 * サイズの一覧と初期値はtextSizeFromと共有する。
 */
export const TEXT_SIZE_SCRIPT = `(function(){try{
  var s=localStorage,d=document.documentElement,sizes=${JSON.stringify(TEXT_SIZES)},fallback=${JSON.stringify(DEFAULT_TEXT_SIZE)};
  var l=s.getItem(${JSON.stringify(TEXT_SIZE_KEYS.list)});
  if(!sizes.includes(l))l=s.getItem(${JSON.stringify(LEGACY_TEXT_SIZE_KEY)})==="large"?"medium":fallback;
  var c=s.getItem(${JSON.stringify(TEXT_SIZE_KEYS.combined)});
  d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.list)},l);
  d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.combined)},sizes.includes(c)?c:fallback);
}catch(e){}})()`;
