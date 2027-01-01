import { reviseOffline, saveOffline } from "@/lib/offlineContents";
import type { PackingListDetail, PackingListItem } from "@/types/api";
import { restoreCheck } from "./checkRecord";
import { unsentCheckOf, type UnsentCheck } from "./unsentChecks";

/**
 * D-304：画面に出しているリストの内容を、通信できないときのために端末に覚える（SC-07・SC-20・長押しのプレビュー）。
 * まだ送っていないチェック（D-303）は別に覚えているので、付ける前の内容にして覚える（開き直したときに、上から重ねる）。
 * 限定公開のリンクと招待リンクは覚えない。写真の読み取りを使えるか（D-309）も覚えない（通信できないと読み取れないため）
 */
export function saveOfflineList(list: PackingListDetail): void {
  saveOffline(`list-${list.id}`, {
    ...list,
    share_token: null,
    invite_token: null,
    invite_expires_at: null,
    can_use_ai: undefined,
    is_fake_ai: undefined,
    items: list.items.map((item) => {
      const unsent = unsentCheckOf(list.id, "item", item.id);
      return unsent?.before ? restoreCheck(item, unsent.before) : item;
    }),
    groups: list.groups.map((group) => {
      const unsent = unsentCheckOf(list.id, "group", group.id);
      return unsent ? { ...group, is_checked: unsent.wasChecked } : group;
    }),
  });
}

/** D-304：そのリストの画面を開いていないうちに送れたチェックを、覚えた内容にも入れる */
export function saveOfflineSentCheck(
  listId: number,
  check: UnsentCheck,
  saved: PackingListItem | null,
): void {
  reviseOffline(`list-${listId}`, (list) => ({
    ...list,
    items: saved
      ? list.items.map((item) =>
          item.id === saved.id
            ? { ...restoreCheck(item, saved), checked_by: saved.checked_by }
            : item,
        )
      : list.items,
    groups:
      check.kind === "group"
        ? list.groups.map((group) =>
            group.id === check.id
              ? { ...group, is_checked: check.wanted }
              : group,
          )
        : list.groups,
  }));
}
