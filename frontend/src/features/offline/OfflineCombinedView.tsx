"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CombinedViewDetail } from "@/features/combined-views/CombinedViewDetail";
import { tokyoDayKey } from "@/features/lists/lastChecked";
import { clientApi } from "@/lib/api/client";
import type { OfflineCommon } from "@/lib/offlineContents";
import type { CombinedView, PackingListDetail } from "@/types/api";
import { OfflineNotice, useFreshness } from "./OfflineNotice";

/** D-304：通信できないときの、まとめ表示（SC-20） */
export function OfflineCombinedView({
  view,
  lists,
  common,
  isFirstLoad,
}: {
  view: CombinedView;
  lists: PackingListDetail[];
  common: OfflineCommon;
  isFirstLoad: boolean;
}) {
  const [page] = useState(() => ({
    renderId: crypto.randomUUID(),
    renderedDay: tokyoDayKey(new Date()),
  }));
  const { isFresh, setFresh, isNoticeShown } = useFreshness(isFirstLoad);
  const freshIds = useRef(new Set<number>());
  // リストごとに読み直すので、全部読めたら最新とみなす
  const offline = useMemo(
    () => ({
      onFresh(listId?: number) {
        if (listId !== undefined) freshIds.current.add(listId);
        if (lists.every((list) => freshIds.current.has(list.id))) {
          setFresh(true);
        }
      },
    }),
    [lists, setFresh],
  );

  // 並べるリスト・順番・名前が、覚えた後に変わっていたら、ページごと開き直す
  useEffect(() => {
    if (!isFresh) return;
    clientApi<CombinedView>(`/combined-views/${view.id}`, {
      userActivity: false,
    }).then(
      (latest) => {
        const isSame =
          latest.name === view.name &&
          latest.lists.map((list) => list.id).join() ===
            lists.map((list) => list.id).join();
        if (!isSame) window.location.reload();
      },
      () => undefined,
    );
  }, [isFresh, view, lists]);

  return (
    <main data-wide-page className="flex flex-col py-8">
      <CombinedViewDetail
        view={view}
        lists={lists}
        renderId={page.renderId}
        renderedDay={page.renderedDay}
        categories={common.categories}
        realtime={isFresh ? common.realtime : null}
        offline={offline}
        offlineNotice={<OfflineNotice isShown={isNoticeShown} />}
      />
    </main>
  );
}
