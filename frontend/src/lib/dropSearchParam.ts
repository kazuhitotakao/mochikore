"use client";

/**
 * 一度だけ出す通知の印（`?verified=1` など）を URL から外す。再読み込み・共有したリンクで、同じ通知を出し直さないため。
 * 画面が出た後（useEffect）で呼ぶ。履歴は増やさない
 */
export function dropSearchParam(name: string): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(name)) return;
  url.searchParams.delete(name);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}
