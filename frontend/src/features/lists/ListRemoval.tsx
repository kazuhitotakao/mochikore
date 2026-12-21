"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PackingListSummary } from "@/types/api";

// 一覧から外れた理由。gone は、ほかの画面で先に削除された・メンバーから外されていたとき
export type RemovedReason = "deleted" | "left" | "gone";

// 削除（所有者）か、抜ける（共同編集のメンバー、D-119）か
export type RemovalKind = "delete" | "leave";

export type ListRemoval = ReturnType<typeof useListRemoval>;

/**
 * SC-05-7・8：リストの削除（API-09）・抜ける（API-60）の確認と送信。リストのカード（SC-05-4・6）と、
 * 非表示のリストの行（SC-05-15、D-257）で同じものを使う。一覧から外れるとカードと確認も消えるので、
 * 送れたときは送信中のまま親へ渡す（二重に送らない）
 */
export function useListRemoval(
  list: PackingListSummary,
  onRemoved: (reason: RemovedReason) => void,
) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const [confirming, setConfirming] = useState<RemovalKind | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(kind: RemovalKind) {
    setError(null);
    setConfirming(kind);
  }

  async function send() {
    const kind = confirming;
    if (!kind) return;
    setSending(true);
    setError(null);
    try {
      await clientApi<void>(
        kind === "delete"
          ? `/lists/${list.id}`
          : `/lists/${list.id}/membership`,
        { method: "DELETE" },
      );
      // D-119：抜けても、足した持ち物はリストに残る
      onRemoved(kind === "delete" ? "deleted" : "left");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // 共通9：ほかの画面で先に削除されていた・すでに外されていたら、一覧から外して読み直す（D-43）
      if (failure instanceof ApiError && failure.status === 404) {
        onRemoved("gone");
        return;
      }
      setError(NETWORK_ERROR_MESSAGE);
      setSending(false);
    }
  }

  return {
    confirming,
    sending,
    error,
    open,
    close: () => setConfirming(null),
    send,
  };
}

/**
 * SC-05-7・8 の確認。「キャンセル」（Esc・外枠も同じ）で閉じたら onCancel を呼ぶ。
 * 「…」から開いたときは、呼ぶ側が「…」を開き直す（D-73・D-189）
 */
export function ListRemovalDialogs({
  list,
  removal,
  onCancel,
}: {
  list: PackingListSummary;
  removal: ListRemoval;
  onCancel: (kind: RemovalKind) => void;
}) {
  return (
    <>
      {/* SC-05-7・D-26・D-119：元のリストを削除する影響は、公開リストの案内と分けて伝える。 */}
      <ConfirmDialog
        open={removal.confirming === "delete"}
        title="リストを削除しますか？"
        message={[
          `「${list.title}」を削除します。`,
          "リスト内の項目もすべて削除されます。",
          ...(list.member_count > 0
            ? ["共同編集のメンバーも使えなくなります。"]
            : []),
        ]}
        caution={
          list.is_public
            ? "※ 公開リストは残ります。「自分の公開リスト」から削除できます。"
            : undefined
        }
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={removal.sending}
        destructive
        error={removal.error}
        onConfirm={() => void removal.send()}
        onCancel={() => {
          removal.close();
          onCancel("delete");
        }}
      />

      {/* D-119：抜けた後に戻るには新しい招待が要るので、確認してから抜ける */}
      <ConfirmDialog
        open={removal.confirming === "leave"}
        title="リストから抜ける"
        message={[
          `「${list.title}」から抜けますか？`,
          "あなたが追加した項目はリストに残ります。",
          // D-236（利用者が選んだ）：自分だけのグループは、ほかのメンバーには見えないので中の項目ごと削除する
          "自分だけのグループは削除されます。",
        ]}
        caution="※ もう一度参加するには、招待リンクが必要です。"
        confirmLabel="リストから抜ける"
        cancelLabel="キャンセル"
        busy={removal.sending}
        destructive
        error={removal.error}
        onConfirm={() => void removal.send()}
        onCancel={() => {
          removal.close();
          onCancel("leave");
        }}
      />
    </>
  );
}
