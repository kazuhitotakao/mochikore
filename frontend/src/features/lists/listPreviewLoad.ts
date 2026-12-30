import { clientApi } from "@/lib/api/client";
import type { PackingListDetail } from "@/types/api";
import { rememberList, snapshotKey } from "./listSnapshot";
import { saveOfflineList } from "./offlineLists";

/**
 * D-226（利用者の指示）：プレビュー（SC-05-14）の中身を API-07 で読む。長押しの途中から読み始め、
 * プレビューを出したときに同じ読み込みを使う（出すまでに届けば、待ちの線を出さない）。
 * 読んだ内容は listSnapshot に覚え、次に同じリストをのぞいたときにすぐ出す（D-148）。
 * まとめ表示のカード（D-234）は combinedViewId を渡し、そのまとめ表示の場所にも覚える。プレビューから開いた画面は、
 * 先に読んだ画面（D-235）をここに覚えた内容で始めるので、前に開いたときの古い内容を出さないため
 */
export function loadListPreview(
  listId: number,
  combinedViewId?: number,
): Promise<PackingListDetail> {
  const request = clientApi<PackingListDetail>(`/lists/${listId}`).then(
    (list) => {
      rememberList(snapshotKey(listId), list);
      if (combinedViewId !== undefined) {
        rememberList(snapshotKey(listId, combinedViewId), list);
      }
      // D-304：のぞいただけのリストも、通信できないときに開けるようにする
      saveOfflineList(list);
      return list;
    },
  );
  // プレビューを出さずに終わった（指を動かした・離した）ときの失敗を、受け取り手のない失敗にしない
  request.catch(() => {});
  return request;
}
