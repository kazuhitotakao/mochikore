"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PublishedListSummary } from "@/types/api";
import { waitForItemSaves } from "./itemSaveQueue";
import { firstTagError } from "./tags";
import { waitForItemAdds } from "./unsavedItems";
import { forgetPublishedSearch } from "./useOwnListSearch";

type PublicationAction = "publish" | "refresh";

type Options = {
  listId: number;
  // D-82：「タグを選択」のおすすめを数えるカテゴリー（このリストのカテゴリー）
  categoryId: number;
  blocked: boolean;
  onPublished: (
    list: PublishedListSummary & { content_updated_at?: string },
    action: PublicationAction,
  ) => void;
  onModerated: () => void;
};

// D-196：公開に失敗したときは、確認の中で理由を読み直せるようにする。
export function usePublishList({
  listId,
  categoryId,
  blocked,
  onPublished,
  onModerated,
}: Options) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const inFlight = useRef(false);
  const [confirming, setConfirming] = useState<PublicationAction | null>(null);
  const [sending, setSending] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [showDisplayName, setShowDisplayName] = useState(false);
  // D-82：一般公開の確認で選んだタグ。「公開する」を押したときに一緒に保存する
  const [tags, setTags] = useState<string[]>([]);

  async function confirmPublish() {
    if (!confirming || blocked || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setDialogError(null);
    try {
      // 保存中に押しても、書き換える前の内容を公開しない（初めての公開も、公開内容の更新も同じ、D-196）。
      await Promise.all([waitForItemSaves(listId), waitForItemAdds(listId)]);
      const published = await clientApi<
        PublishedListSummary & { content_updated_at?: string }
      >(`/lists/${listId}/public-content`, {
        method: confirming === "refresh" ? "PUT" : "POST",
        body:
          confirming === "publish" && (showDisplayName || tags.length > 0)
            ? {
                ...(showDisplayName ? { show_display_name: true } : {}),
                ...(tags.length > 0 ? { tags } : {}),
              }
            : undefined,
      });
      if (confirming === "publish") forgetPublishedSearch();
      setConfirming(null);
      onPublished(published, confirming);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        setConfirming(null);
        router.refresh();
        return;
      }
      if (failure instanceof ApiError && failure.code === "list_moderated") {
        onModerated();
        setConfirming(null);
        return;
      }
      setDialogError(
        failure instanceof ApiError && failure.status < 500
          ? (firstTagError(failure.errors) ?? failure.message)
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
    showDisplayName,
    setShowDisplayName,
    categoryId,
    tags,
    setTags,
    requestPublish: (action: PublicationAction = "publish") => {
      if (blocked || inFlight.current) return;
      setDialogError(null);
      setShowDisplayName(false);
      setTags([]);
      setConfirming(action);
    },
    confirmPublish: () => void confirmPublish(),
    cancelPublish: () => setConfirming(null),
  };
}

export type PublishList = ReturnType<typeof usePublishList>;
