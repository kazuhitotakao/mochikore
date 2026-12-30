"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { CombinedLoading } from "@/features/combined-views/CombinedLoading";
import { ListIndexLoading } from "@/features/lists/ListIndexLoading";
import { ListLoading } from "@/features/lists/ListLoading";
import { useHydrating } from "@/lib/useHydrating";
import { OfflineCombinedView } from "./OfflineCombinedView";
import { OfflineList } from "./OfflineList";
import { OfflineLists } from "./OfflineLists";
import { OfflineMissing } from "./OfflineMissing";
import { loadOfflineScreen, type OfflineScreenContents } from "./offlineLoad";

/**
 * D-304（利用者の指示）：通信できないときの画面。URL は開こうとした画面のまま（usePathname）で、
 * 自分のリスト一覧（SC-05）・リストの内容（SC-07）・まとめ表示（SC-20）を、端末に覚えた内容（lib/offlineContents）から
 * 本物と同じ部品で出す。通信が戻ったら、部品が裏で読み直して最新にする（ページは読み込み直さない）。
 * ほかの画面と、この端末で開いたことのないリストは OfflineMissing を出す
 */
export function OfflineScreen() {
  const pathname = usePathname();
  // この枠はどの URL でも同じ HTML なので、どの画面かは引き継いだ後に決める。
  // aria-busy は、スクロールの位置を戻す処理（LastScreenSync）に、まだ中身がないことを伝える
  const hydrating = useHydrating();
  // 通信できずにこの枠から開いたか。通信が戻った後にアプリの中で移ってきたときは false（Next.js が枠を使い回す）
  const [isFirstLoad] = useState(hydrating);
  if (hydrating) return <main aria-busy="true" />;
  return (
    <OfflinePath key={pathname} pathname={pathname} isFirstLoad={isFirstLoad} />
  );
}

function OfflinePath({
  pathname,
  isFirstLoad,
}: {
  pathname: string;
  isFirstLoad: boolean;
}) {
  const [contents, setContents] = useState<
    OfflineScreenContents | "loading" | "missing"
  >("loading");

  useEffect(() => {
    let cancelled = false;
    void loadOfflineScreen(pathname).then((loaded) => {
      if (!cancelled) setContents(loaded ?? "missing");
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (contents === "missing")
    return <OfflineMissing pathname={pathname} isFirstLoad={isFirstLoad} />;
  if (contents === "loading") {
    if (pathname === "/lists") return <ListIndexLoading />;
    return pathname.startsWith("/combined/") ? (
      <CombinedLoading />
    ) : (
      <ListLoading />
    );
  }
  switch (contents.kind) {
    case "index":
      return <OfflineLists index={contents.index} isFirstLoad={isFirstLoad} />;
    case "list":
      return (
        <OfflineList
          list={contents.list}
          common={contents.common}
          isFirstLoad={isFirstLoad}
        />
      );
    case "combined":
      return (
        <OfflineCombinedView
          view={contents.view}
          lists={contents.lists}
          common={contents.common}
          isFirstLoad={isFirstLoad}
        />
      );
  }
}
