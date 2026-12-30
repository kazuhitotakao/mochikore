"use client";

import { useMemo, useState } from "react";
import {
  combinedViewIdFrom,
  combinedViewPath,
} from "@/features/combined-views/returnPath";
import { tokyoDayKey } from "@/features/lists/lastChecked";
import { ListDetail } from "@/features/lists/ListDetail";
import {
  isShowChecked,
  SHOW_CHECKED_PARAM,
} from "@/features/lists/showChecked";
import type { OfflineCommon } from "@/lib/offlineContents";
import type { PackingListDetail } from "@/types/api";
import { OfflineNotice, useFreshness } from "./OfflineNotice";

/** D-304：通信できないときの、リストの内容（SC-07） */
export function OfflineList({
  list,
  common,
  isFirstLoad,
}: {
  list: PackingListDetail;
  common: OfflineCommon;
  isFirstLoad: boolean;
}) {
  // サーバーのページ（app/lists/[listId]/(list)/page.tsx）が渡すものと同じ値を、ここで作る
  const [page] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      renderId: crypto.randomUUID(),
      renderedDay: tokyoDayKey(new Date()),
      showChecked: isShowChecked(params.get(SHOW_CHECKED_PARAM) ?? undefined),
      combinedViewId: combinedViewIdFrom(params.get("from") ?? undefined),
    };
  });
  const { isFresh, setFresh, isNoticeShown } = useFreshness(isFirstLoad);
  const offline = useMemo(
    () => ({ onFresh: () => setFresh(true) }),
    [setFresh],
  );

  return (
    <main className="flex flex-1 flex-col py-8">
      <OfflineNotice isShown={isNoticeShown} className="mb-4" />
      <ListDetail
        list={list}
        renderId={page.renderId}
        renderedDay={page.renderedDay}
        categories={common.categories}
        initialShowChecked={page.showChecked}
        backHref={
          page.combinedViewId === null
            ? "/lists"
            : combinedViewPath(page.combinedViewId)
        }
        combinedViewId={page.combinedViewId}
        // 通信できないうちに接続の部品（pusher-js）を読むと、読めないまま終わる。通信が戻ってからつなぐ
        realtime={isFresh ? common.realtime : null}
        offline={offline}
      />
    </main>
  );
}
