"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AppLink } from "@/components/AppLink";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon } from "@/components/Icon";
import { RowMenu } from "@/components/RowMenu";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { useReusedValue } from "@/lib/pageReuse";
import type { PaginatedResponse, PublishedListSummary } from "@/types/api";
import { tokyoDateLabel } from "./lastChecked";
import { rememberRemovedPublication } from "./listPublications";
import { publicListDetailFromListHref } from "./publicSearch";

const NOTICE_DURATION_MS = 5000;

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
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [displayNameNotice, setDisplayNameNotice] = useState<string | null>(
    null,
  );
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const visible = lists.filter((list) => !removed.has(list.id));
  const headingRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (page > lastPage) router.replace(ownPage(lastPage));
  }, [lastPage, page, router]);

  useEffect(() => {
    if (!displayNameNotice) return;
    const timer = setTimeout(
      () => setDisplayNameNotice(null),
      NOTICE_DURATION_MS,
    );
    return () => clearTimeout(timer);
  }, [displayNameNotice]);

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

  async function changeDisplayName(id: number, show: boolean) {
    if (busy.current || refreshing) return;
    busy.current = true;
    setSavingDisplayName(true);
    setDisplayNameError(null);
    setNotice(null);
    setDisplayNameNotice(null);
    try {
      await clientApi(`/me/public-lists/${id}/display-name`, {
        method: "PATCH",
        body: { show_display_name: show },
      });
      // D-32：変更前の名前が手元の公開一覧や詳細に残らないよう、表示を読み直す。
      startRefresh(() => router.refresh());
      setDisplayNameNotice(
        show ? "表示名を公開しました。" : "表示名を非公開にしました。",
      );
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      setDisplayNameError(
        "表示名の設定を保存できませんでした。もう一度お試しください。",
      );
    } finally {
      busy.current = false;
      setSavingDisplayName(false);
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
      {displayNameError && (
        <p role="alert" className="text-sm text-danger">
          {displayNameError}
        </p>
      )}
      {visible.length === 0 ? (
        <p className="text-muted">公開したリストはありません。</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((list) => (
            <li
              key={list.id}
              className="relative card press-card hover:border-line-strong"
            >
              <AppLink
                href={publicListDetailFromListHref(list.id, ownPage(page))}
                prefetch={false}
                data-card-link
                className="flex min-h-11 flex-col gap-1 rounded-[0.875rem] px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <span className="pr-8 font-medium wrap-break-word">
                  {list.title}
                </span>
                <span className="mt-1 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                  {list.author_display_name && (
                    <span title="表示名を公開" className="tag-status">
                      <Icon name="person" className="size-3.5" />
                      <span className="sr-only">表示名を公開</span>
                    </span>
                  )}
                  <time
                    dateTime={list.published_at}
                    suppressHydrationWarning
                    className="ml-auto"
                  >
                    {tokyoDateLabel(new Date(list.published_at), new Date())}
                    に公開
                  </time>
                </span>
              </AppLink>
              <div className="absolute top-0 right-0 p-0.5">
                <RowMenu
                  label={`「${list.title}」の公開リストの操作`}
                  open={openMenuId === list.id}
                  onOpenChange={(open) => setOpenMenuId(open ? list.id : null)}
                  disabled={sending || savingDisplayName || refreshing}
                  items={[
                    {
                      key: "display-name",
                      label: list.author_display_name
                        ? "表示名を非公開"
                        : "表示名を公開",
                      icon: "person",
                      onSelect: () =>
                        void changeDisplayName(
                          list.id,
                          !list.author_display_name,
                        ),
                    },
                    {
                      key: "delete",
                      label: "削除",
                      icon: "trash",
                      danger: true,
                      onSelect: () => {
                        setNotice(null);
                        setDisplayNameNotice(null);
                        setError(null);
                        setTarget(list);
                      },
                    },
                  ]}
                />
              </div>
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
      {displayNameNotice && (
        <>
          <div
            aria-hidden="true"
            className="h-[calc(3rem+env(safe-area-inset-bottom))] shrink-0"
          />
          <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background pb-[env(safe-area-inset-bottom)] sm:border-x">
            <p role="status" className="px-5 py-3 text-sm">
              {displayNameNotice}
            </p>
          </div>
        </>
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
        onCancel={() => {
          setOpenMenuId(target?.id ?? null);
          setTarget(null);
        }}
        onConfirm={() => void remove()}
      />
    </>
  );
}
