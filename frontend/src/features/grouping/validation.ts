// 09_バリデーション V-14・D-57。Laravel の lang/ja/validation.php（groups.*.name）と同じ文言にする

import { trimLikeLaravel } from "@/features/auth/validation";
import { validateName } from "@/features/lists/validation";

// D-57：1リスト0〜20グループ
export const MAX_GROUPS = 20;
export const GROUP_NAME_MAX_LENGTH = 100;
// D-57：グループ名に使えない予約名
export const RESERVED_GROUP_NAME = "未分類";
// D-282：みんなで共有の項目を自分だけのグループへ移そうとしたとき。Laravel（API-19・30）が断るときの文と同じ
export const PRIVATE_MOVE_MESSAGE =
  "みんなで共有の項目は、「自分だけ」のグループへ移せません。";

/**
 * V-14：前後の空白を削った後で1〜100文字（D-143）、途中の改行・タブはだめ。予約名と、同じリストの中の同名もだめ。
 * 同名は空白を削った後の完全一致で比べる。大文字・小文字や表記の違いはまとめない（D-57）。
 */
export function validateGroupName(
  value: string,
  otherNames: readonly string[],
): string | undefined {
  const basic = validateName(value, "グループ名", GROUP_NAME_MAX_LENGTH);
  if (basic) return basic;

  const name = trimLikeLaravel(value);
  if (name === RESERVED_GROUP_NAME) return "このグループ名は使用できません。";
  if (otherNames.includes(name)) return "同じ名前のグループがあります。";

  return undefined;
}

/**
 * V-21：よく使うグループの名前。グループ名（V-14）と同じ条件で、空欄だけ専用の文にする。
 * 同じ名前の候補は上書きするので、同名は確かめない（D-122・D-172）。
 */
export function validateSavedGroupName(value: string): string | undefined {
  const basic = validateName(
    value,
    "グループ名",
    GROUP_NAME_MAX_LENGTH,
    "保存するグループ名を入力してください。",
  );
  if (basic) return basic;

  return trimLikeLaravel(value) === RESERVED_GROUP_NAME
    ? "このグループ名は使用できません。"
    : undefined;
}
