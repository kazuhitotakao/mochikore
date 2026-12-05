"use client";

import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { rememberSavedValue, useReusedValue } from "@/lib/pageReuse";
import type { Category, PackingListDetail } from "@/types/api";
import { ListForm } from "./ListForm";

type Props = {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  list: PackingListDetail;
  categories: Category[];
  returnHref: string;
};

/**
 * SC-06 リストの編集の入力欄。D-148：使い回して出したときは、裏でリストの内容（API-07）だけを読み直す
 * （画面ごとの読み直しは、手元に残したリストの内容（SC-07）なども捨ててしまうため）
 */
export function EditListForm({
  renderId,
  list: initialList,
  categories,
  returnHref,
}: Props) {
  const handleFailure = useReusedReadFailure();
  // 最後に分かっている内容は、読む API（API-07）のパスで覚える（SC-07・SC-05 のどちらから開いても同じ）
  const memoryKey = `/lists/${initialList.id}`;
  const list = useReusedValue(
    renderId,
    memoryKey,
    initialList,
    async () => {
      const fresh = await clientApi<PackingListDetail>(memoryKey);
      // D-119：所有者でなくなっていたら、消えたときと同じく「ページが見つかりません」にする（ページと同じ判定）
      if (!fresh.is_owner) {
        throw new ApiError(404, "not_found", "ページが見つかりません。");
      }
      return fresh;
    },
    handleFailure,
  );

  return (
    <ListForm
      // D-148：読み直して内容が変わっていたら、新しい内容で作り直す（古い値を保存しない）
      key={list.updated_at}
      categories={categories}
      list={list}
      returnHref={returnHref}
      // D-119：共同編集中（メンバーがいる・招待リンクがある）は公開のスイッチを押せなくする
      collaborative={list.member_count > 0 || list.invite_token !== null}
      // D-148：保存した後にもう一度開いたとき、保存の前の内容が一瞬出ないよう、保存できた内容を覚える
      onSaved={(saved) => rememberSavedValue(memoryKey, list, saved)}
    />
  );
}
