// D-135・D-153：項目名の小・中・大は14・16・20px。中には以前の「小」と同じ保存値を使う。
export const TEXT_SIZES = ["xsmall", "small", "large"] as const;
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

// 古い共通設定は、通常リストで選び直したときに消す。
export const LEGACY_TEXT_SIZE_KEY = "mochikore:text-size";
export const LEGACY_COMPACT_KEY = "mochikore:compact-display";

export function textSizeFrom(stored: string | null): TextSize {
  // 5段階の15・18pxを保存していた場合は、中央の16pxへ戻す。
  return TEXT_SIZES.find((size) => size === stored) ?? DEFAULT_TEXT_SIZE;
}

/**
 * Reactより先に覚えた値を読み、開いたときから選んだ大きさで描く。
 * localStorageが読めないときは、layout.tsxが付けた初期値を使う。
 * サイズの一覧と初期値はtextSizeFromと共有する。
 */
export const TEXT_SIZE_SCRIPT = `(function(){try{
  var s=localStorage,d=document.documentElement,sizes=${JSON.stringify(TEXT_SIZES)},fallback=${JSON.stringify(DEFAULT_TEXT_SIZE)};
  function read(key){var saved=s.getItem(key);return sizes.includes(saved)?saved:fallback;}
  d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.list)},read(${JSON.stringify(TEXT_SIZE_KEYS.list)}));
  d.setAttribute(${JSON.stringify(TEXT_SIZE_ATTRIBUTES.combined)},read(${JSON.stringify(TEXT_SIZE_KEYS.combined)}));
}catch(e){}})()`;
