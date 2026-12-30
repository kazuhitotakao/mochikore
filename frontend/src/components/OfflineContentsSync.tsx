"use client";

import { useEffect } from "react";
import { flushOffline, onFirstOfflineWrite } from "@/lib/offlineContents";
import { registerServiceWorker } from "@/lib/serviceWorker";

/**
 * D-304：開いたリストの中身を端末に覚える処理の、アプリ全体で1つの受け持ち。画面には何も出さない。
 * 通信できないときの仕組み（Service Worker）は、初めてリストの中身を覚えたときに入れる（ログインしない人には入れない）。
 * アプリを閉じる・ほかのアプリへ移るときは、書くのを待っている分をすぐ書く
 */
export function OfflineContentsSync() {
  useEffect(() => {
    onFirstOfflineWrite(registerServiceWorker);
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushOffline();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushOffline);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushOffline);
    };
  }, []);

  return null;
}
