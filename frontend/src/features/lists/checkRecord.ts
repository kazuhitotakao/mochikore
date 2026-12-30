import type { PackingListItem } from "@/types/api";

// D-122・D-245：チェックの記録（前回のチェックとチェックした人）を、保存の前に画面で先に出すための決まり（D-146）。
// 経過は Laravel がサーバーの時刻で数える（PackingListItem::CHECK_CORRECTION_SECONDS）。
// ここは同じ秒数で先に出すだけで、保存できたら返った値に置き換える

const CHECK_CORRECTION_MS = 60_000;

/**
 * 1件ずつ外したとき、外した時刻を覚えるか。付けてから1分以内に外したのは付け間違いの取り消しで（D-122）、
 * サーバーが付ける前の記録に戻す。その後の付け直しは新しいチェックなので、覚えない。
 * D-288：履歴を全部消した項目には残す記録がないので、すぐの付け直しも新しいチェックとして出す
 */
export function opensRecheckWindow(
  lastCheckedAt: string | null,
  now: number,
): boolean {
  if (lastCheckedAt === null) return false;
  return now - new Date(lastCheckedAt).getTime() > CHECK_CORRECTION_MS;
}

/**
 * D-245（利用者が案から選んだ）：1件ずつ外してから1分以内に付け直したら、外したのを取り消したとみなし、
 * 前の記録を残す（「3日前」を「今日」に変えない）
 */
export function keepsCheckRecord(
  uncheckedAt: number | undefined,
  now: number,
): boolean {
  return uncheckedAt !== undefined && now - uncheckedAt <= CHECK_CORRECTION_MS;
}

// D-146：画面だけで変えたチェック（保存の前）。付けたときは前回の日付を今にし（D-122）、それまでの前回を1つ前にする（D-270）。
// チェックした人は保存できてから出す（前にチェックした人の名前を出さないよう、空にしておく、D-130）。
// 付けた日時は、保存できるまで端末の時刻（at）で持つ。保存できたら Laravel の日時に替え、その組を覚える（savedChecks、D-280）
export function checkedLocally(
  item: PackingListItem,
  checked: boolean,
  at = new Date().toISOString(),
): PackingListItem {
  if (item.is_checked === checked) return item;
  return {
    ...item,
    is_checked: checked,
    last_checked_at: checked ? at : item.last_checked_at,
    previous_checked_at: checked
      ? item.last_checked_at
      : item.previous_checked_at,
    checked_by: checked ? null : item.checked_by,
  };
}

// 保存に失敗したとき、押す前のチェック・前回の日付・チェックした人に戻す
export function restoreCheck(
  item: PackingListItem,
  previous: PackingListItem,
): PackingListItem {
  return {
    ...item,
    is_checked: previous.is_checked,
    last_checked_at: previous.last_checked_at,
    previous_checked_at: previous.previous_checked_at,
    checked_by: previous.checked_by,
  };
}
