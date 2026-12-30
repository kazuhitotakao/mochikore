"use client";

import { useEffect, useState } from "react";
import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";
import { readOffline } from "@/lib/offlineContents";

/**
 * D-304：通信できないときに、覚えていない画面を開いた。通信が戻ったら、自分で本物の画面を開き直す
 * （ここには入力中のものがないので、読み込み直してよい）
 */
export function OfflineMissing({
  pathname,
  isFirstLoad,
}: {
  pathname: string;
  isFirstLoad: boolean;
}) {
  // 覚えた一覧がなければ、押しても開けないので出さない（一覧の画面そのものもここに入る）
  const [hasIndex, setHasIndex] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readOffline("index").then((index) => {
      if (!cancelled) setHasIndex(index !== null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // 枠を直接開いた（/offline）ときは、一覧へ
    if (pathname === "/offline") {
      window.location.replace("/lists");
      return;
    }
    // 通信が戻った後にアプリの中で移ってくると、Next.js がこの枠を使い回す。本物の画面を開く
    if (!isFirstLoad) {
      window.location.reload();
      return;
    }
    const reload = () => window.location.reload();
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, [pathname, isFirstLoad]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 py-12 text-center">
      <span className="flex size-20 items-center justify-center rounded-full bg-brand-soft text-brand">
        <Icon name="missing" className="size-10" />
      </span>
      <h1 className="text-xl font-medium">
        通信できないため、
        <br />
        この画面を開けません。
      </h1>
      <div className="flex w-full max-w-xs flex-col gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn-primary"
        >
          もう一度読み込む
        </button>
        {hasIndex && (
          // 通信できないときは、Next.js がページごと開き直し、Service Worker が覚えた一覧を出す
          <AppLink href="/lists" prefetch={false} className="btn-outline">
            自分のリストを見る
          </AppLink>
        )}
      </div>
    </main>
  );
}
