import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { tokyoDateLabel } from "./lastChecked";

// D-42・D-136：リスト編集（SC-06）とリストの内容（SC-07）の公開のスイッチで、同じ公開範囲を確認する。
// 公開するのはそのときの内容の写しなので、後で変えても公開内容は変わらないことも伝える
export const PUBLISH_MESSAGE =
  "このリストを公開しますか？ログインしていない人を含め、誰でも見られるようになります。リスト名、説明文、カテゴリー、グループ名、持ち物が公開されます。公開した後にリストを変えても、公開内容は変わりません。";

// D-136：公開内容を、今のリストの内容で置き換える前の確認
export const REFRESH_MESSAGE = "今のリストの内容で公開内容を置き換えますか？";

// 共通4：切り替えが保存できたときの通知。SC-06 と SC-07 で同じ文言
export function visibilityChangedNotice(isPublic: boolean): string {
  return isPublic ? "リストを公開しました。" : "リストを非公開にしました。";
}

// D-136：公開内容を更新できたときの通知
export const REFRESHED_NOTICE = "公開内容を更新しました。";

/**
 * D-136：公開中のとき、いつの内容を公開しているか（「11/29の内容」）。日本時間で、今年でなければ年も出す。
 */
export function publicContentLabel(
  publicUpdatedAt: string,
  now: Date = new Date(),
): string {
  return `${tokyoDateLabel(new Date(publicUpdatedAt), now)}の内容`;
}

export function visibilityErrorMessage(
  error: unknown,
  // D-136：公開（API-14）か、公開内容の更新（API-73）か
  action: "publish" | "refresh" = "publish",
): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;

  switch (error.code) {
    case "list_has_no_items":
      return action === "refresh"
        ? "公開内容を更新するには、持ち物が1件以上必要です。"
        : "公開するには持ち物が1件以上必要です。";
    case "list_moderated":
      return "このリストは運営により非公開になっています。";
    // D-119：開いた後にメンバーが参加した・別の画面で招待リンクを作ったとき
    case "list_collaborative":
      return "共同編集中のリストは公開できません。";
    case "validation_error":
      return error.errors.is_public?.[0] ?? error.message;
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}
