import { clientApi } from "@/lib/api/client";
import type { PackingListDetail } from "@/types/api";
import { rememberList, snapshotKey } from "./listSnapshot";

/**
 * D-226（利用者の指示）：プレビュー（SC-05-14）の中身を API-07 で読む。長押しの途中から読み始め、
 * プレビューを出したときに同じ読み込みを使う（出すまでに届けば、待ちの線を出さない）。
 * 読んだ内容は listSnapshot に覚え、次に同じリストをのぞいたときにすぐ出す（D-148）
 */
export function loadListPreview(listId: number): Promise<PackingListDetail> {
  const request = clientApi<PackingListDetail>(`/lists/${listId}`).then(
    (list) => {
      rememberList(snapshotKey(listId), list);
      return list;
    },
  );
  // プレビューを出さずに終わった（指を動かした・離した）ときの失敗を、受け取り手のない失敗にしない
  request.catch(() => {});
  return request;
}
