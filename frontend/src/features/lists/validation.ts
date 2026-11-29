// 09_バリデーション V-04〜V-06・V-08・V-33・C-01・C-04（D-92）。Laravel の lang/ja/validation.php と同じ文言にする

import { trimLikeLaravel } from "@/features/auth/validation";

export const TITLE_MAX_LENGTH = 50;
export const ITEM_NAME_MAX_LENGTH = 50;
export const DESCRIPTION_MAX_LENGTH = 500;
// V-33・D-141：持ち物のメモ
export const MEMO_MAX_LENGTH = 200;
// D-141：残りがこの文字数を切ったときだけ、メモの欄の下に残りの文字数を出す
export const MEMO_COUNT_THRESHOLD = 20;
// D-50：1人100件まで
export const MAX_LISTS = 100;

// V-04・V-08：途中の改行・タブ。Laravel（NormalizesListText）と同じ文字
const LINE_BREAK_OR_TAB = /[\t\n\x0b\x0c\r\x85\u2028\u2029]/u;

/**
 * C-01：Laravel 標準の前後空白削除の後の文字数を、コードポイントで数える。
 */
export function titleLength(value: string): number {
  return [...trimLikeLaravel(value)].length;
}

/**
 * V-06：Laravel が保存する形。前後の空白を削り、途中の CRLF・CR を LF にそろえる。
 */
export function normalizeDescription(value: string): string {
  return trimLikeLaravel(value).replace(/\r\n?/g, "\n");
}

export function descriptionLength(value: string): number {
  return [...normalizeDescription(value)].length;
}

/**
 * V-33：持ち物のメモは説明文（V-06）と同じ形で保存する。空欄は Laravel が null にする（メモなし）。
 */
export function normalizeMemo(value: string): string | null {
  const memo = normalizeDescription(value);
  return memo === "" ? null : memo;
}

export function memoLength(value: string): number {
  return [...normalizeDescription(value)].length;
}

export function validateMemo(value: string): string | undefined {
  if (memoLength(value) > MEMO_MAX_LENGTH) {
    return "メモは200文字以内で入力してください。";
  }

  return undefined;
}

/**
 * V-04・V-08・V-11：名前の確かめ方は、リスト名・持ち物名・よく使う項目の名前で同じ。
 * 必須→長さ→形式の順に、最初の違反だけを返す（C-04）。
 */
export function validateName(
  value: string,
  label: string,
  max: number,
  requiredMessage = `${label}を入力してください。`,
): string | undefined {
  const name = trimLikeLaravel(value);

  if (name === "") return requiredMessage;
  if ([...name].length > max)
    return `${label}は${max}文字以内で入力してください。`;
  if (LINE_BREAK_OR_TAB.test(name))
    return `${label}は改行せずに入力してください。`;

  return undefined;
}

const COPY_SUFFIX = "（コピー）";

/**
 * D-116・D-118：写して作る新しいリストの名前の初期値「元の名前（コピー）」。
 * 50文字を超えるときは元の名前の末尾を削る。文字数はコードポイントで数える（C-01）。
 */
export function copyTitle(title: string): string {
  const room = TITLE_MAX_LENGTH - [...COPY_SUFFIX].length;
  return [...title].slice(0, room).join("") + COPY_SUFFIX;
}

export function validateTitle(value: string): string | undefined {
  return validateName(value, "リスト名", TITLE_MAX_LENGTH);
}

export function validateItemName(value: string): string | undefined {
  return validateName(value, "持ち物名", ITEM_NAME_MAX_LENGTH);
}

// V-11：よく使う項目の名前は持ち物名と同じ条件で、空欄だけ専用の文にする
export function validateSavedItemName(value: string): string | undefined {
  return validateName(
    value,
    "項目名",
    ITEM_NAME_MAX_LENGTH,
    "保存する項目名を入力してください。",
  );
}

/**
 * V-05：10種類から1つ選ぶ。
 */
export function validateCategory(value: number | null): string | undefined {
  return value === null ? "カテゴリーを選択してください。" : undefined;
}

/**
 * V-06：任意。空欄は Laravel が null にする。
 */
export function validateDescription(value: string): string | undefined {
  if (descriptionLength(value) > DESCRIPTION_MAX_LENGTH) {
    return "説明文は500文字以内で入力してください。";
  }

  return undefined;
}

// D-119・V-27：共同編集のメンバーに見せる表示名
export const DISPLAY_NAME_MAX_LENGTH = 20;
// D-119：所有者を入れて1リスト10人まで
export const MAX_PEOPLE = 10;

export function validateDisplayName(value: string): string | undefined {
  return validateName(value, "表示名", DISPLAY_NAME_MAX_LENGTH);
}
