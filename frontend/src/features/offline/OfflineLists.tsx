"use client";

import { useMemo, useState } from "react";
import { OwnListsScreen } from "@/features/lists/OwnListsScreen";
import { clientApi } from "@/lib/api/client";
import type { OfflineIndex } from "@/lib/offlineContents";
import type { MyAvatar } from "@/types/api";
import { OfflineNotice, useFreshness } from "./OfflineNotice";

/** D-304：通信できないときの、自分のリスト一覧（SC-05） */
export function OfflineLists({
  index,
  isFirstLoad,
}: {
  index: OfflineIndex;
  isFirstLoad: boolean;
}) {
  const [renderId] = useState(() => crypto.randomUUID());
  const { setFresh, isNoticeShown } = useFreshness(isFirstLoad);
  // 写真は端末に覚えない。通信が戻ったら読む
  const [avatar, setAvatar] = useState<string | null>(null);
  const offline = useMemo(
    () => ({
      onFresh() {
        setFresh(true);
        clientApi<MyAvatar>("/me/avatar", { userActivity: false }).then(
          (latest) => setAvatar(latest.avatar),
          () => undefined,
        );
      },
    }),
    [setFresh],
  );

  return (
    <OwnListsScreen
      {...index}
      avatar={avatar}
      renderId={renderId}
      offline={offline}
      notice={<OfflineNotice isShown={isNoticeShown} />}
    />
  );
}
