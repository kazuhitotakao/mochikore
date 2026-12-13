"use client";

import { useEffect, useState } from "react";
import { clearCarriedNotice, peekCarriedNotice } from "./carriedNotice";

// 02_画面配置 共通4：結果の通知は数秒で消す
const NOTICE_DURATION_MS = 5000;

/**
 * D-230：公開リスト詳細（SC-11）で自分の公開リストを削除して、公開リスト一覧（SC-10）へ戻ったときの結果の通知。
 * SC-10 にはほかの通知がないので、自分の公開リスト（SC-21）と同じ形で画面下に出す
 */
export function CarriedNoticeBar() {
  const [notice, setNotice] = useState(() => peekCarriedNotice()?.text ?? null);
  useEffect(clearCarriedNotice, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  return (
    <>
      <div
        aria-hidden="true"
        className="h-[calc(3rem+env(safe-area-inset-bottom))] shrink-0"
      />
      <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background pb-[env(safe-area-inset-bottom)] sm:border-x">
        <p role="status" className="px-5 py-3 text-sm">
          {notice}
        </p>
      </div>
    </>
  );
}
