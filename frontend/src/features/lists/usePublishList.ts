"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PublishedListSummary } from "@/types/api";

type Options = {
  listId: number;
  blocked: boolean;
  onPublished: (list: PublishedListSummary) => void;
  onModerated: () => void;
};

// D-196：公開に失敗したときは、確認の中で理由を読み直せるようにする。
export function usePublishList({
  listId,
  blocked,
  onPublished,
  onModerated,
}: Options) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const inFlight = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  async function confirmPublish() {
    if (blocked || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setDialogError(null);
    try {
      const published = await clientApi<PublishedListSummary>(
        `/lists/${listId}/public-content`,
        { method: "POST" },
      );
      setConfirming(false);
      onPublished(published);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        setConfirming(false);
        router.refresh();
        return;
      }
      if (failure instanceof ApiError && failure.code === "list_moderated") {
        onModerated();
        setConfirming(false);
        return;
      }
      setDialogError(
        failure instanceof ApiError && failure.status < 500
          ? failure.message
          : NETWORK_ERROR_MESSAGE,
      );
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return {
    confirming,
    sending,
    dialogError,
    requestPublish: () => {
      if (blocked || inFlight.current) return;
      setDialogError(null);
      setConfirming(true);
    },
    confirmPublish: () => void confirmPublish(),
    cancelPublish: () => setConfirming(false),
  };
}

export type PublishList = ReturnType<typeof usePublishList>;
