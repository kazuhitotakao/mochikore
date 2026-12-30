"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import {
  clearOffline,
  offlineKeyOf,
  removeOffline,
} from "@/lib/offlineContents";

/**
 * D-304：端末に覚えたリストの中身を消す。画面には何も出さない。
 * - all：ログイン（SC-02）の画面。ログインの期限が切れて移ってきたときも、前の人の中身を残さない
 * - screen：「ページが見つかりません」。削除された・外されたリストを、通信できないときに出さない
 */
export function ForgetOfflineContents({
  target,
}: {
  target: "all" | "screen";
}) {
  const pathname = usePathname();

  useEffect(() => {
    if (target === "all") {
      void clearOffline();
      return;
    }
    const key = offlineKeyOf(pathname);
    if (key) void removeOffline(key);
  }, [target, pathname]);

  return null;
}
