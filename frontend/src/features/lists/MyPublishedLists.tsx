"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppLink } from "@/components/AppLink";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { useReusedValue } from "@/lib/pageReuse";
import type { PaginatedResponse, PublishedListSummary } from "@/types/api";
import { tokyoDateLabel } from "./lastChecked";
import { rememberRemovedPublication } from "./listPublications";
import { publicListDetailFromListHref } from "./publicSearch";

function ownPage(page: number): string {
  return page > 1 ? `/lists/published?page=${page}` : "/lists/published";
}

export function MyPublishedLists({
  renderId,
  page,
  initial,
}: {
  renderId: string;
  page: number;
  initial: { lists: PublishedListSummary[]; lastPage: number };
}) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const handleReadFailure = useReusedReadFailure();
  const path = `/me/public-lists?page=${page}`;
  // D-148：公開後に開き直すと、手元に残っている一覧には新しい公開リストがないため読み直す。
  const { lists, lastPage } = useReusedValue(
    renderId,
    path,
    initial,
    async () => {
      const result = await clientApi<PaginatedResponse<PublishedListSummary>>(
        path,
        { includeMeta: true, userActivity: true },
      );
      return { lists: result.data, lastPage: result.meta.last_page };
    },
    handleReadFailure,
  );
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [target, setTarget] = useState<PublishedListSummary | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const visible = lists.filter((list) => !removed.has(list.id));
  const headingRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (page > lastPage) router.replace(ownPage(lastPage));
  }, [lastPage, page, router]);

  function finish(id: number, message: string) {
    rememberRemovedPublication(id);
    setRemoved((ids) => new Set(ids).add(id));
    setTarget(null);
    setNotice(message);
    if (visible.length === 1 && page > 1) {
      router.replace(ownPage(page - 1));
    } else {
      router.refresh();
      requestAnimationFrame(() => headingRef.current?.focus());
    }
  }

  async function remove() {
    if (!target || busy.current) return;
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      await clientApi(`/me/public-lists/${target.id}`, { method: "DELETE" });
      finish(target.id, "公開リストを削除しました。");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        finish(target.id, "この公開リストはすでに削除されています。");
        return;
      }
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <p
        role="status"
        ref={headingRef}
        tabIndex={-1}
        className={notice ? "text-sm" : "sr-only"}
      >
        {notice}
      </p>
      {visible.length === 0 ? (
        <p className="text-muted">公開したリストはありません。</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((list) => (
            <li
              key={list.id}
              className="card flex items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <AppLink
                  href={publicListDetailFromListHref(list.id, ownPage(page))}
                  prefetch={false}
                  className="tap-target block wrap-break-word font-medium hover:underline"
                >
                  {list.title}
                </AppLink>
                <time
                  dateTime={list.published_at}
                  suppressHydrationWarning
                  className="text-sm text-muted"
                >
                  {tokyoDateLabel(new Date(list.published_at), new Date())}
                  に公開
                </time>
              </div>
              <button
                type="button"
                aria-label={`「${list.title}」の公開リストを削除`}
                className="btn-danger-outline btn-sm tap-target shrink-0"
                onClick={() => {
                  setNotice(null);
                  setError(null);
                  setTarget(list);
                }}
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
      {lastPage > 1 && (
        <nav
          aria-label="ページ送り"
          className="flex items-center justify-between gap-2"
        >
          {page > 1 ? (
            <AppLink
              href={ownPage(page - 1)}
              prefetch={false}
              className="btn-outline"
            >
              前へ
            </AppLink>
          ) : (
            <span />
          )}
          <span className="text-sm text-muted">
            {page} / {lastPage}
          </span>
          {page < lastPage ? (
            <AppLink
              href={ownPage(page + 1)}
              prefetch={false}
              className="btn-outline"
            >
              次へ
            </AppLink>
          ) : (
            <span />
          )}
        </nav>
      )}
      <ConfirmDialog
        open={target !== null}
        title="公開リストを削除しますか？"
        message={[
          `「${target?.title ?? ""}」の公開を終了します。`,
          "公開ページは見られなくなります。",
        ]}
        caution="※ ほかの人が自分用にコピーしたリストは残ります。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        error={error}
        busy={sending}
        destructive
        onCancel={() => setTarget(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
