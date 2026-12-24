// 09_バリデーション V-45・V-46（D-82）：公開リストのタグ。Laravel の lang/ja/validation.php と同じ文言にする

import { trimLikeLaravel } from "@/features/auth/validation";

// 1つの公開リストに付けられる数と、1タグの文字数（Laravel の Tag::MAX_PER_LIST・MAX_LENGTH）
export const TAG_MAX_COUNT = 5;
export const TAG_MAX_LENGTH = 20;

// 空白・改行・「#」は使えない（Laravel の Tag::NAME_PATTERN と同じ文字）
const UNUSABLE = /[\s\p{Z}\p{Cc}#＃]/u;

/**
 * 「タグを選択」の入力欄の文字から、探す・足すタグの名前を取り出す。前後の空白を削り、
 * 表示の「#キャンプ」をまねて先頭に付けた「#」「＃」は外す（利用者が案から選んだ。途中の「#」は tagError で断る）
 */
export function typedTag(text: string): string {
  return trimLikeLaravel(trimLikeLaravel(text).replace(/^[#＃]+/u, ""));
}

/**
 * 新しく足すタグの名前の違反。Laravel と同じく、前後の空白を削ってから確かめる。
 */
export function tagError(name: string): string | undefined {
  const value = trimLikeLaravel(name);
  if (value === "") return "タグを入力してください。";
  if ([...value].length > TAG_MAX_LENGTH)
    return "タグは20文字以内で入力してください。";
  if (UNUSABLE.test(value)) return "タグに空白や「#」は使えません。";
  return undefined;
}

/**
 * 同じタグかを見分ける文字。全角と半角・大文字と小文字・ひらがなとカタカナの違いをまとめる（D-82）。
 * 画面で選んだタグが重ならないようにするためだけに使い、最後は Laravel（Tag::normalize）が決める。
 */
export function tagKey(name: string): string {
  return (
    trimLikeLaravel(name)
      // 全角の英数字・記号と空白を半角に
      .replace(/[\uFF01-\uFF5E]/g, (char) =>
        String.fromCharCode(char.charCodeAt(0) - 0xfee0),
      )
      .replace(/\u3000/g, " ")
      // 半角カナを全角に（濁点・半濁点も1文字にまとめる）
      .replace(/[\uFF61-\uFF9F]+/g, (run) => run.normalize("NFKC"))
      // カタカナをひらがなに（「ヴ」「ヵ」「ヶ」も）
      .replace(/[\u30A1-\u30F6]/g, (char) =>
        String.fromCharCode(char.charCodeAt(0) - 0x60),
      )
      .toLowerCase()
  );
}

export function sameTag(a: string, b: string): boolean {
  return tagKey(a) === tagKey(b);
}

// D-82：タグは「#キャンプ」の形で出す
export function tagLabel(name: string): string {
  return `#${name}`;
}

/**
 * 公開（API-14）・タグの置き換え（API-96）の入力エラーから、タグの最初の文を読む（tags と tags.0 など）。
 */
export function firstTagError(
  errors: Record<string, string[]>,
): string | undefined {
  return Object.entries(errors).find(
    ([key]) => key === "tags" || key.startsWith("tags."),
  )?.[1][0];
}
