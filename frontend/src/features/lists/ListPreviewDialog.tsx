"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AppLink } from "@/components/AppLink";
import { openModal } from "@/components/openModal";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { rememberOpeningTitle, type ListStatus } from "@/lib/openingTitle";
import { rememberPrefetched } from "@/lib/pageReuse";
import type { PackingListDetail, PackingListItem } from "@/types/api";
import { lastSeenList, snapshotKey } from "./listSnapshot";
import { shownContents } from "./shownContents";

type Props = {
  listId: number;
  // D-226：中身の読み込み（API-07）。長押しの途中から読み始めたもの（listPreviewLoad）
  load: Promise<PackingListDetail>;
  title: string;
  // 押してリストを開くときに、骨組みの見出しへ渡すカードの印（OwnListCard と同じ）
  listBadges: ListStatus & { category: string };
  onClose: () => void;
};

type Section = {
  key: string;
  // 未分類は見出しを出さない（SC-07-6 と同じ）
  name: string | null;
  items: PackingListItem[];
};

const bySortOrder = (a: { sort_order: number }, b: { sort_order: number }) =>
  a.sort_order - b.sort_order;

// SC-07 と同じく、名前付きグループの順に並べ、未分類を最後に置く。チェックしていない項目だけを出す（カードの「n件」と同じ、D-187）
// D-250：非表示の項目・グループは出さない（SC-07 の一覧と同じ）
function uncheckedSections(list: PackingListDetail): Section[] {
  const shown = shownContents(list.groups, list.items);
  const unchecked = shown.items
    .filter((item) => !item.is_checked)
    .sort(bySortOrder);
  const groups = [...shown.groups].sort(bySortOrder);
  const groupIds = new Set(groups.map((group) => group.id));
  const sections: Section[] = groups.map((group) => ({
    key: `group-${group.id}`,
    name: group.name,
    items: unchecked.filter((item) => item.group_id === group.id),
  }));
  sections.push({
    key: "loose",
    name: null,
    items: unchecked.filter(
      (item) => item.group_id === null || !groupIds.has(item.group_id),
    ),
  });
  return sections.filter((section) => section.items.length > 0);
}

/**
 * SC-05-14・D-222（利用者が案から選んだ）：リストのカードを指で長押ししたときに出す、中身ののぞき見。
 * チェックしていない項目をグループごとに見るだけで、チェックはできない。押すとリストを開き、外を押すと閉じる。
 * 中身は API-07 で読む。前に開いた・のぞいたリストなら、覚えている内容（D-148・D-226）をすぐ出してから読み直した内容に替える。
 */
export function ListPreviewDialog({
  listId,
  load,
  title,
  listBadges,
  onClose,
}: Props) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const [list, setList] = useState<PackingListDetail | null>(
    () => lastSeenList(snapshotKey(listId)) ?? null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    load
      .then((fresh) => {
        if (current) setList(fresh);
      })
      .catch((failure: unknown) => {
        if (!current || redirectIfAuthError(failure)) return;
        // 共通9：ほかの画面で削除された・メンバーから外されたリスト（D-43）
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "このリストは見つかりません。"
            : NETWORK_ERROR_MESSAGE,
        );
      });
    return () => {
      current = false;
    };
  }, [load, redirectIfAuthError]);

  const href = `/lists/${listId}`;

  return (
    <PreviewDialog
      href={href}
      title={title}
      onOpen={() => rememberOpeningTitle(href, { title, listBadges })}
      onClose={onClose}
    >
      {error ? (
        <PreviewError message={error} />
      ) : !list ? (
        <PreviewLoading />
      ) : (
        <UncheckedItemsPreview list={list} />
      )}
    </PreviewDialog>
  );
}

type PreviewDialogProps = {
  // 押したときに開く画面
  href: string;
  title: string;
  // 押して開くときに、骨組みの見出しへ渡す名前などを覚える（公開リストのプレビューは渡さない、D-258）
  onOpen?: () => void;
  onClose: () => void;
  children: ReactNode;
};

/**
 * 長押しのプレビューの外枠（SC-05-14。まとめ表示のカード（D-234）・公開リストのカード（D-258）も同じ）。中身ごと1つのリンクで、
 * 押した所にかかわらず開く。外（後ろの暗い所）を押す・Esc で閉じる。
 * D-235（利用者が案から選んだ）：出した時点で行き先の画面全体を先に読み、押したら骨組みを挟まずに中身を出す
 */
export function PreviewDialog({
  href,
  title,
  onOpen,
  onClose,
  children,
}: PreviewDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    openModal(ref.current);
  }, []);

  // D-235：先に読んだ画面は、開いたときに裏で読み直す（lib/pageReuse.ts）。
  // 開いた画面のパス（usePathname）と比べるので、戻り先などの ?from=（公開リストのカード、D-258）は外す
  useEffect(() => {
    rememberPrefetched(href.split("?")[0]);
  }, [href]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // 外（後ろの暗い所）を押したら閉じる。中のリンクを押したときは、リンクが受ける
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-2xl bg-background p-0 text-foreground backdrop:bg-overlay/50 open:flex open:flex-col"
    >
      {/* 中身ごと1つのリンクにする（押した所にかかわらず開く）。押しても閉じず、次の画面に替わるときに一覧ごと消える
          （先に閉じると、次の画面が出るまで後ろの一覧が見えてバタついた、利用者の報告）。戻ると一覧は作り直すので残らない。
          D-235：ほかのリンクは骨組み（loading.tsx）までしか先に読まないが、ここは画面全体を読む（Laravel へも送るので、
          ログインの期限も延びる。長押しは利用者の操作なので、D-36 の例外にした）。Next.js は本番だけ先に読む */}
      <AppLink
        href={href}
        prefetch={true}
        onClick={onOpen}
        className="flex min-h-0 flex-col rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        <h2
          id={titleId}
          className="shrink-0 border-b border-line px-5 pt-4 pb-3 text-lg font-bold wrap-break-word"
        >
          {title}
        </h2>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-1 pb-4">
          {children}
        </div>
      </AppLink>
    </dialog>
  );
}

export function PreviewError({ message }: { message: string }) {
  return (
    <p role="alert" className="pt-3 text-danger">
      {message}
    </p>
  );
}

/** 中身が届くまでの待ちの線。rows は線の数 */
export function PreviewLoading({ rows = 3 }: { rows?: number }) {
  return (
    // D-173：ほかの画面の待ちの線と同じく、待ちが0.3秒を超えたときだけ出す（すぐ届いたときに点滅させない）
    <div role="status" className="pt-2">
      <span className="sr-only">読み込み中</span>
      <div aria-hidden="true" className="loading-rows-late">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex h-9 items-center gap-2.5">
            <span className="size-4 shrink-0 rounded-full border-2 border-line-soft" />
            <span
              className={`h-3 rounded bg-sunken ${index % 2 === 0 ? "w-3/5" : "w-2/5"}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 1つのリストの、チェックしていない項目（グループの順・未分類は最後）。groupHeading はグループ名の見出しの段
 * （リストのプレビューは h3、まとめ表示のプレビューはリスト名の下なので h4）
 */
export function UncheckedItemsPreview({
  list,
  groupHeading: GroupHeading = "h3",
}: {
  list: PackingListDetail;
  groupHeading?: "h3" | "h4";
}) {
  const sections = uncheckedSections(list);
  if (sections.length === 0) {
    return (
      <p className="pt-3 text-muted">
        {shownContents(list.groups, list.items).items.length === 0
          ? "項目はまだありません。"
          : "すべてチェック済みです。"}
      </p>
    );
  }
  return sections.map((section) => (
    <section
      key={section.key}
      className={
        section.name === null && sections.length > 1
          ? "mt-2 border-t border-line pt-1"
          : undefined
      }
    >
      {section.name !== null && (
        <GroupHeading className="pt-3 pb-1 text-sm font-bold text-muted wrap-break-word">
          {section.name}
        </GroupHeading>
      )}
      <ul>
        {section.items.map((item) => (
          <li key={item.id} className="flex items-start gap-2.5 py-1.5">
            {/* チェック欄の形（D-192）。押せないので、見た目だけ */}
            <span
              aria-hidden="true"
              className="mt-[0.3em] size-4 shrink-0 rounded-full border-2 border-line-strong"
            />
            <span className="min-w-0 wrap-break-word">{item.name}</span>
          </li>
        ))}
      </ul>
    </section>
  ));
}
