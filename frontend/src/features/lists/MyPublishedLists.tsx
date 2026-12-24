"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  focusNextAfterRemoval,
  useInputModality,
} from "@/components/menuFocus";
import { RowMenu } from "@/components/RowMenu";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { rememberSavedValue, useReusedValue } from "@/lib/pageReuse";
import type { PublishedListSummary } from "@/types/api";
import { AuthorChip } from "./AuthorChip";
import { clearCarriedNotice, peekCarriedNotice } from "./carriedNotice";
import { tokyoDateLabel } from "./lastChecked";
import { rememberRemovedPublication } from "./listPublications";
import { OwnListSearchBar } from "./OwnListSearchBar";
import { MY_PUBLIC_LISTS_API } from "./publicResultsMemory";
import { PreviewablePublicListLink } from "./PublicListPreview";
import { publicListDetailFromListHref } from "./publicSearch";
import { ReactionCounts } from "./ReactionCounts";
import { TagPicker } from "./TagPicker";
import { prefetchTagSuggestions } from "./tagSuggestions";
import { firstTagError, tagLabel } from "./tags";
import { useOwnListSearch } from "./useOwnListSearch";

const NOTICE_DURATION_MS = 5000;

const MY_PUBLIC_LISTS_PATH = "/lists/published";

// 覚える内容（rememberSavedValue）は項目を重ねられる形にするので、一覧を包んで持つ
type Published = { lists: PublishedListSummary[] };

export function MyPublishedLists({
  renderId,
  initial,
}: {
  renderId: string;
  initial: Published;
}) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const handleReadFailure = useReusedReadFailure();
  // D-148：公開後に開き直すと、手元に残っている一覧には新しい公開リストがないため読み直す。
  const read = useReusedValue(
    renderId,
    MY_PUBLIC_LISTS_API,
    initial,
    // 画面を開いた操作なので、ログインの期限を延ばす（D-36）
    async () => ({
      lists: await clientApi<PublishedListSummary[]>(MY_PUBLIC_LISTS_API, {
        userActivity: true,
      }),
    }),
    handleReadFailure,
  );
  // D-148：この画面で削除・表示名を変えた後の一覧。router.refresh は手元に残したほかの画面（自分のリスト一覧など）も
  // 捨てるので使わず、保存できた内容を重ねた一覧をここに置く。使い回しの読み直しが届いたらそちらを使う
  const [changed, setChanged] = useState<{
    base: Published;
    value: Published;
  }>();
  const shown = changed?.base === read ? changed.value : read;
  const { lists } = shown;
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [target, setTarget] = useState<PublishedListSummary | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // 共通4：結果の通知は画面下に出し、数秒で消す。
  // D-230：公開リスト詳細（SC-11）で公開リストを削除して戻ったときは、その結果から始める
  const [notice, setNotice] = useState<string | null>(
    () => peekCarriedNotice()?.text ?? null,
  );
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  // D-82：「タグを編集」で開いている公開リスト。「完了」で保存し、失敗したら選んだ内容を残してエラーを出す
  const [tagTarget, setTagTarget] = useState<PublishedListSummary | null>(null);
  const [savingTags, setSavingTags] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);
  const visible = lists.filter((list) => !removed.has(list.id));
  // D-210（利用者が案から選んだ）：全部を1画面に出し、自分のリスト一覧と同じ検索・カテゴリーで絞り込む
  const search = useOwnListSearch(visible, "published");
  const { results } = search;
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const focusAfterRemoval = useRef<number | null>(null);
  // D-189：消した後に次のカードへ移すかを、最後の操作がキーボードかで決める
  useInputModality();

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(clearCarriedNotice, []);

  // 消したカードにあったカーソルを、次のカードへ移す。0件になったら空の表示へ（SC-05 と同じ）。
  // D-189：キーボードで操作していたときだけ（focusNextAfterRemoval）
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
    focusNextAfterRemoval(target);
  }, [removed]);

  function applyChange(nextLists: PublishedListSummary[]) {
    const value = { lists: nextLists };
    // もう一度開いたときも、変えた後の一覧から始める（D-148）
    rememberSavedValue(MY_PUBLIC_LISTS_API, shown, value);
    setChanged({ base: read, value });
  }

  function finish(id: number, message: string) {
    const index = results.findIndex((list) => list.id === id);
    focusAfterRemoval.current = Math.max(index, 0);
    rememberRemovedPublication(id);
    // 全部が画面にあるので、読み直さずに外すだけでよい（D-210）。外した番号も覚え、裏の読み直しが後から届いても出さない
    setRemoved((ids) => new Set(ids).add(id));
    applyChange(lists.filter((list) => list.id !== id));
    setTarget(null);
    setNotice(message);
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
      applyChange(
        lists.map((list) =>
          list.id === id
            ? { ...list, author_display_name: updated.author_display_name }
            : list,
        ),
      );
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

  async function saveTags(list: PublishedListSummary, tags: string[]) {
    if (busy.current) return;
    busy.current = true;
    setSavingTags(true);
    setTagError(null);
    setNotice(null);
    try {
      const updated = await clientApi<PublishedListSummary>(
        `/me/public-lists/${list.id}/tags`,
        { method: "PUT", body: { tags } },
      );
      // 保存できたタグ（最初に登録された書き方・同じタグはまとめた後）をすぐ出す。公開リスト一覧・詳細は、使い回すときに読み直す（D-148）
      applyChange(
        lists.map((entry) =>
          entry.id === list.id ? { ...entry, tags: updated.tags } : entry,
        ),
      );
      setTagTarget(null);
      setNotice("タグを保存しました。");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // D-196：ほかの画面・端末で削除していたときは、削除と同じく一覧から外す
      if (failure instanceof ApiError && failure.status === 404) {
        setTagTarget(null);
        finish(list.id, "この公開リストはすでに削除されています。");
        return;
      }
      setTagError(
        failure instanceof ApiError && failure.code === "validation_error"
          ? (firstTagError(failure.errors) ?? failure.message)
          : NETWORK_ERROR_MESSAGE,
      );
    } finally {
      busy.current = false;
      setSavingTags(false);
    }
  }

  return (
    <>
      {search.available && (
        <OwnListSearchBar
          search={search}
          label="自分の公開リスト"
          onChange={() => setOpenMenuId(null)}
        />
      )}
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
      ) : results.length === 0 ? (
        <p ref={emptyRef} tabIndex={-1} className="outline-none">
          見つかりませんでした。
        </p>
      ) : (
        <ul ref={listRef} className="flex flex-col gap-2">
          {results.map((list) => (
            <li
              key={list.id}
              className="relative card press-card hover:border-line-strong"
            >
              {/* D-258：指で長押しすると中身のプレビューを出す。このカードの「…」・確認を出している間は出さない（SC-05 と同じ） */}
              <PreviewablePublicListLink
                href={publicListDetailFromListHref(
                  list.id,
                  MY_PUBLIC_LISTS_PATH,
                )}
                publicListId={list.id}
                title={list.title}
                blocked={
                  openMenuId === list.id ||
                  target !== null ||
                  tagTarget !== null ||
                  sending ||
                  savingDisplayName
                }
                prefetch={false}
                data-card-link
                className="flex min-h-11 flex-col gap-1 rounded-[0.875rem] px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <span className="pr-8 font-medium wrap-break-word">
                  {list.title}
                </span>
                {/* D-82：付けたタグ。押せない文字で並べる（公開リスト詳細 SC-11 でも押せない。タグで探すのは公開リスト一覧の「タグで探す」） */}
                {list.tags.length > 0 && (
                  <span className="tag-hash">
                    {list.tags.map((name) => (
                      <span key={name}>{tagLabel(name)}</span>
                    ))}
                  </span>
                )}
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
              </PreviewablePublicListLink>
              <div className="absolute top-0 right-0 p-0.5">
                <RowMenu
                  label={`「${list.title}」の公開リストの操作`}
                  open={openMenuId === list.id}
                  onOpenChange={(open) => {
                    // D-267：「タグを編集」で開く前に、そのカテゴリーのおすすめを読んでおく
                    if (open) prefetchTagSuggestions(list.category.id);
                    setOpenMenuId(open ? list.id : null);
                  }}
                  disabled={sending || savingDisplayName || savingTags}
                  items={[
                    // D-82：公開した後にタグを変える。今のタグを選んだ状態で「タグを選択」を開く
                    {
                      key: "tags",
                      label: "タグを編集",
                      icon: "tag",
                      onSelect: () => {
                        setNotice(null);
                        setDisplayNameError(null);
                        setTagError(null);
                        setTagTarget(list);
                      },
                    },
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
      {tagTarget && (
        <TagPicker
          categoryId={tagTarget.category.id}
          initial={tagTarget.tags}
          saving={savingTags}
          error={tagError}
          onDone={(tags) => void saveTags(tagTarget, tags)}
          // D-189：閉じたら（Esc・外枠も同じ）、そのカードの「…」を開き直す
          onClose={() => {
            setOpenMenuId(tagTarget.id);
            setTagTarget(null);
            setTagError(null);
          }}
        />
      )}
    </>
  );
}
