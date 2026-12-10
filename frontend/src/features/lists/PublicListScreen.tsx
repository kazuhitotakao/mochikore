"use client";

import type { ComponentProps } from "react";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { rememberSavedValue, useReusedValue } from "@/lib/pageReuse";
import type { PublicPackingListDetail } from "@/types/api";
import { PublicListView } from "./PublicListView";
import { rememberLikesInResults } from "./publicResultsMemory";

type Props = ComponentProps<typeof PublicListView> & {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  // 読み直すときの API のパス（SC-11 は API-16、SC-18 は API-48）
  readPath: string;
};

/**
 * 公開リスト詳細（SC-11）と限定公開のリスト（SC-18）。D-148：使い回して出したときは、裏で中身だけを読み直す
 * （画面ごとの読み直しは、手元に残した公開リストの一覧（SC-10）なども捨ててしまうため）。
 * 公開をやめた・リンクを止めたなどで読めなければ、画面ごと読み直して「ページが見つかりません」を出す（D-43）
 */
export function PublicListScreen({
  renderId,
  readPath,
  list: initialList,
  ...viewProps
}: Props) {
  const handleFailure = useReusedReadFailure();
  const list = useReusedValue(
    renderId,
    // 最後に分かっている内容は、読む API のパスごとに覚える
    readPath,
    initialList,
    () => clientApi<PublicPackingListDetail>(readPath),
    handleFailure,
  );

  return (
    <PublicListView
      list={list}
      // D-203：いいねした後に戻って開き直したとき、前の状態が一瞬出ないよう覚える
      onLikeSaved={(state) => {
        rememberSavedValue(readPath, list, state);
        rememberLikesInResults(list.id, state.likes_count);
      }}
      {...viewProps}
    />
  );
}
