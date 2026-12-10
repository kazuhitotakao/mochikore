"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppLink } from "@/components/AppLink";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RowMenu } from "@/components/RowMenu";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { rememberSavedValue, useReusedValue } from "@/lib/pageReuse";
import type { PaginatedResponse, PublishedListSummary } from "@/types/api";
import { AuthorChip } from "./AuthorChip";
import { tokyoDateLabel } from "./lastChecked";
import { rememberRemovedPublication } from "./listPublications";
import { publicListDetailFromListHref } from "./publicSearch";
import { ReactionCounts } from "./ReactionCounts";

const NOTICE_DURATION_MS = 5000;

type OwnPage = { lists: PublishedListSummary[]; lastPage: number };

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
  initial: OwnPage;
}) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const handleReadFailure = useReusedReadFailure();
  const path = `/me/public-lists?page=${page}`;
  // D-148：公開後に開き直すと、手元に残っている一覧には新しい公開リストがないため読み直す。
  const read = useReusedValue(
    renderId,
    path,
    initial,
    async () => readOwnPage(path, true),
    handleReadFailure,
  );
  // D-148：この画面で削除・表示名を変えた後の一覧。router.refresh は手元に残したほかの画面（自分のリスト一覧など）も
  // 捨てるので使わず、保存できた内容と API で読み直した一覧をここに置く。使い回しの読み直しが届いたらそちらを使う
  const [changed, setChanged] = useState<{ base: OwnPage; value: OwnPage }>();
  const shown = changed?.base === read ? changed.value : read;
  const { lists, lastPage } = shown;
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [target, setTarget] = useState<PublishedListSummary | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // 共通4：結果の通知は画面下に出し、数秒で消す
  const [notice, setNotice] = useState<string | null>(null);
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const visible = lists.filter((list) => !removed.has(list.id));
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const focusAfterRemoval = useRef<number | null>(null);

  useEffect(() => {
    if (page > lastPage) router.replace(ownPage(lastPage));
  }, [lastPage, page, router]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // 消したカードにあったカーソルを、次のカードへ移す。0件になったら空の表示へ（SC-05 と同じ）
  useEffect(() => {
    const index = focusAfterRemoval.current;
    if (index === null) return;
    focusAfterRemoval.current = null;
    const links =
      listRef.current?.querySelectorAll<HTMLElement>("[data-card-link]") ?? [];
    const target =
      links.length > 0
        ? links[Math.min(index, links.length - 1)]
        : emptyRef.current;
    target?.focus();
  }, [removed]);

  function applyChange(value: OwnPage) {
    // もう一度開いたときも、変えた後の一覧から始める（D-148）
    rememberSavedValue(path, shown, value);
    setChanged({ base: read, value });
  }

  function finish(id: number, message: string) {
    const index = visible.findIndex((list) => list.id === id);
    rememberRemovedPublication(id);
    setRemoved((ids) => new Set(ids).add(id));
    setTarget(null);
    setNotice(message);
    if (visible.length === 1 && page > 1) {
      router.replace(ownPage(page - 1));
      return;
    }
    focusAfterRemoval.current = Math.max(index, 0);
    // 次のページから繰り上がる公開リストとページ数を、この一覧だけ API で読み直す。
    // 読み直せなかったときは、消した分を外した一覧のままにする
    readOwnPage(path, false).then(applyChange, () => {});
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
    if (busy.current) return;
    busy.current = true;
    setSavingDisplayName(true);
    setDisplayNameError(null);
    setNotice(null);
    try {
      const updated = await clientApi<PublishedListSummary>(
        `/me/public-lists/${id}/display-name`,
        { method: "PATCH", body: { show_display_name: show } },
      );
      // D-32：保存できた表示名の印をすぐ出す。公開リスト一覧・詳細は、使い回すときに読み直す（D-148）
      applyChange({
        ...shown,
        lists: lists.map((list) =>
          list.id === id
            ? { ...list, author_display_name: updated.author_display_name }
            : list,
        ),
      });
      setNotice(show ? "表示名を公開しました。" : "表示名を非公開にしました。");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // D-196：ほかの画面・端末で削除していたときは、削除と同じく一覧から外す
      if (failure instanceof ApiError && failure.status === 404) {
        finish(id, "この公開リストはすでに削除されています。");
        return;
      }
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
      {visible.length === 0 ? (
        <div className="flex flex-col gap-2">
          <p ref={emptyRef} tabIndex={-1} className="text-muted outline-none">
            公開したリストはありません。
          </p>
          {/* D-204：公開のしかたを1行で */}
          <p className="text-sm text-muted">
            リストの「…」→「共有・公開」から公開できます。
          </p>
        </div>
      ) : (
        <ul ref={listRef} className="flex flex-col gap-2">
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
                {/* D-32（利用者の指示）：表示名を公開しているリストは、印だけでなく公開リスト一覧（SC-10）と同じ札で表示名も出す。
                    1行に収め、入りきらない名前は「…」で省く（いいねの数と公開日を先に取る） */}
                <span className="mt-1 flex min-h-6 items-center gap-2 text-sm text-muted">
                  {list.author_display_name && (
                    <AuthorChip
                      name={list.author_display_name}
                      singleLine
                      className="min-w-0"
                    />
                  )}
                  {/* D-203：公開した本人に、いいねとコピーした人の数を見せる */}
                  <ReactionCounts
                    likes={list.likes_count}
                    copies={list.copies_count}
                  />
                  <time
                    dateTime={list.published_at}
                    suppressHydrationWarning
                    className="ml-auto shrink-0 whitespace-nowrap"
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
                  disabled={sending || savingDisplayName}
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
                        setDisplayNameError(null);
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
      {(notice || displayNameError) && (
        <>
          <div
            aria-hidden="true"
            className="h-[calc(3rem+env(safe-area-inset-bottom))] shrink-0"
          />
          <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background pb-[env(safe-area-inset-bottom)] sm:border-x">
            {displayNameError ? (
              <p role="alert" className="px-5 py-3 text-sm text-danger">
                {displayNameError}
              </p>
            ) : (
              <p role="status" className="px-5 py-3 text-sm">
                {notice}
              </p>
            )}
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

async function readOwnPage(
  path: string,
  userActivity: boolean,
): Promise<OwnPage> {
  const result = await clientApi<PaginatedResponse<PublishedListSummary>>(
    path,
    { includeMeta: true, userActivity },
  );
  return { lists: result.data, lastPage: result.meta.last_page };
}
