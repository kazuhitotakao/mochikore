"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { ApiError } from "@/lib/api/errors";
import { useAuthErrorRedirect } from "./useAuthErrorRedirect";

/**
 * D-148：使い回した画面を API で読み直せなかったとき（lib/pageReuse.ts の useReusedValue）の扱い。
 * - ログインし直し・メール認証が必要：SC-02・SC-04 へ移る（共通7・8）
 * - 404：消えた・見られなくなったので、画面ごと読み直して「ページが見つかりません」を出す（D-43）
 * - 通信の失敗など：出している内容のままにする（自動では送り直さない）
 */
export function useReusedReadFailure(): (failure: unknown) => void {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();

  return useCallback(
    (failure: unknown) => {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        router.refresh();
      }
    },
    [router, redirectIfAuthError],
  );
}
