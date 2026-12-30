import { rememberList, snapshotKey } from "@/features/lists/listSnapshot";
import {
  fillRestoredChecks,
  hasUnsentChecks,
  withUnsentChecks,
} from "@/features/lists/unsentChecks";
import {
  offlineKeyOf,
  readOffline,
  type OfflineCommon,
  type OfflineIndex,
} from "@/lib/offlineContents";
import type { CombinedView, PackingListDetail } from "@/types/api";

export type OfflineScreenContents =
  | { kind: "index"; index: OfflineIndex }
  | { kind: "list"; list: PackingListDetail; common: OfflineCommon }
  | {
      kind: "combined";
      view: CombinedView;
      lists: PackingListDetail[];
      common: OfflineCommon;
    };

/** D-304：開こうとした画面を、端末に覚えた内容から読む。覚えていなければ null */
export async function loadOfflineScreen(
  pathname: string,
): Promise<OfflineScreenContents | null> {
  const key = offlineKeyOf(pathname);
  if (key === null) return null;
  if (key === "index") return loadIndex();
  const common = (await readOffline("common"))?.data;
  if (!common) return null;
  const id = Number(pathname.split("/")[2]);
  if (key === `list-${id}`) {
    const list = await loadList(id);
    return list && { kind: "list", list: list.data, common };
  }

  const view = (await readOffline(`combined-${id}`))?.data;
  if (!view) return null;
  const lists: PackingListDetail[] = [];
  for (const { id: listId } of view.lists) {
    const list = await loadList(listId);
    if (list) lists.push(list.data);
  }
  return lists.length > 0 ? { kind: "combined", view, lists, common } : null;
}

async function loadList(listId: number) {
  const stored = await readOffline(`list-${listId}`);
  if (stored) fillRestoredChecks(listId, stored.data);
  return stored;
}

// 一覧を覚えた後に開いたリストは、件数・未チェックの数が一覧より新しい。まだ送っていないチェック（D-303）のあるリストも、
// 付けたとおりの数で出す。使い回した一覧と同じく、最後に見た内容（listSnapshot）として渡すと、OwnListIndex が重ねる
async function loadIndex(): Promise<OfflineScreenContents | null> {
  const stored = await readOffline("index");
  if (!stored) return null;
  for (const { id } of stored.data.lists) {
    const list = await loadList(id);
    if (!list) continue;
    if (list.savedAt <= stored.savedAt && !hasUnsentChecks(id)) continue;
    rememberList(snapshotKey(id), withUnsentChecks(id, list.data));
  }
  return { kind: "index", index: stored.data };
}
