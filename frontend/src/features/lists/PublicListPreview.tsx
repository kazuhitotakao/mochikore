"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { AppLink } from "@/components/AppLink";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { rememberedValue, rememberSavedValue } from "@/lib/pageReuse";
import type { PublicPackingListDetail } from "@/types/api";
import {
  PreviewDialog,
  PreviewError,
  PreviewLoading,
} from "./ListPreviewDialog";
import { useLongPressPreview } from "./useLongPressPreview";

type Item = PublicPackingListDetail["items"][number];

// 公開リスト詳細（SC-11）が中身を読む API-16 のパス。SC-11 は、最後に分かっている内容をこのパスごとに覚える（D-148）
function publicListReadPath(publicListId: number): string {
  return `/public/lists/${publicListId}`;
}

/**
 * D-258：公開リストのプレビューの中身を API-16 で読む（D-226 と同じく、長押しの途中から読み始める）。
 * 読んだ内容は SC-11 の覚えた内容にも入れる。プレビューから開いた SC-11 は、先に読んだ画面（D-235）を
 * 覚えた内容で始めるので、前に開いたときの古い内容（いいねの数など）を出さないため
 */
function loadPublicListPreview(
  publicListId: number,
): Promise<PublicPackingListDetail> {
  const path = publicListReadPath(publicListId);
  const request = clientApi<PublicPackingListDetail>(path).then((list) => {
    rememberSavedValue(path, list, list);
    return list;
  });
  // プレビューを出さずに終わった（指を動かした・離した）ときの失敗を、受け取り手のない失敗にしない
  request.catch(() => {});
  return request;
}

type Section = {
  key: string;
  // 未分類は見出しを出さない（SC-05-14 のプレビューと同じ）
  name: string | null;
  items: Item[];
};

// SC-11 と同じく、グループの順（API-16 が表示順で返す）に並べ、未分類を最後に置く。項目のないグループは出さない
function publicSections(list: PublicPackingListDetail): Section[] {
  const groupIds = new Set(list.groups.map((group) => group.id));
  const sections: Section[] = list.groups.map((group) => ({
    key: `group-${group.id}`,
    name: group.name,
    items: list.items.filter((item) => item.group_id === group.id),
  }));
  sections.push({
    key: "loose",
    name: null,
    items: list.items.filter(
      (item) => item.group_id === null || !groupIds.has(item.group_id),
    ),
  });
  return sections.filter((section) => section.items.length > 0);
}

// 公開した時点の項目（D-136）。チェックを持たないので、SC-11 と同じくチェック欄の形は出さない
function PublicItemsPreview({ list }: { list: PublicPackingListDetail }) {
  const sections = publicSections(list);
  if (sections.length === 0) {
    return <p className="pt-3 text-muted">項目はまだありません。</p>;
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
        <h3 className="pt-3 pb-1 text-sm font-bold text-muted wrap-break-word">
          {section.name}
        </h3>
      )}
      <ul>
        {section.items.map((item) => (
          <li
            key={item.id}
            className="border-b border-line-soft py-2 wrap-break-word last:border-b-0"
          >
            {item.name}
          </li>
        ))}
      </ul>
    </section>
  ));
}

function PublicListPreviewDialog({
  publicListId,
  load,
  href,
  title,
  onClose,
}: {
  publicListId: number;
  load: Promise<PublicPackingListDetail>;
  href: string;
  title: string;
  onClose: () => void;
}) {
  // 前に開いた・のぞいた公開リストなら、覚えている内容をすぐ出してから読み直した内容に替える（D-226 と同じ）
  const [list, setList] = useState<PublicPackingListDetail | null>(
    () =>
      rememberedValue<PublicPackingListDetail>(
        publicListReadPath(publicListId),
      ) ?? null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    load
      .then((fresh) => {
        if (current) setList(fresh);
      })
      .catch((failure: unknown) => {
        if (!current) return;
        // 共通9：公開をやめた・運営が取り下げた公開リスト（D-43・D-197）。ログインなしでも読めるので、ログインへは移さない
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "この公開リストは見つかりません。"
            : NETWORK_ERROR_MESSAGE,
        );
      });
    return () => {
      current = false;
    };
  }, [load]);

  return (
    <PreviewDialog href={href} title={title} onClose={onClose}>
      {error ? (
        <PreviewError message={error} />
      ) : !list ? (
        <PreviewLoading />
      ) : (
        <PublicItemsPreview list={list} />
      )}
    </PreviewDialog>
  );
}

type Props = Omit<ComponentProps<typeof AppLink>, "href" | "ref"> & {
  href: string;
  // 公開ID（D-136）
  publicListId: number;
  title: string;
  // 「…」や確認を出している間は、長押ししてもプレビューを出さない
  blocked?: boolean;
};

/**
 * D-258（利用者の指示）：公開リストのカード（SC-10・SC-21）のリンク。指で長押しすると、SC-05-14 と同じく
 * 中身のプレビューを出す（押すと公開リスト詳細（SC-11）を開き、外を押す・Esc で閉じる。マウスでは出さない）。
 * プレビューはリンクの中に置けないので、リンクの隣に出す
 */
export function PreviewablePublicListLink({
  href,
  publicListId,
  title,
  blocked = false,
  className = "",
  children,
  ...linkProps
}: Props) {
  const link = useRef<HTMLAnchorElement>(null);
  const {
    preview,
    closePreview,
    startHold,
    trackHold,
    releaseHold,
    preventTouchMenu,
  } = useLongPressPreview({
    container: link,
    load: () => loadPublicListPreview(publicListId),
    sortable: false,
  });

  return (
    <>
      <AppLink
        {...linkProps}
        ref={link}
        href={href}
        onPointerDown={(event) => startHold(event, blocked || preview !== null)}
        onPointerMove={(event) => {
          trackHold(event);
        }}
        onPointerUp={releaseHold}
        onPointerCancel={releaseHold}
        // 指の長押しはプレビューに使うので、端末のメニュー（Android のリンクのメニュー）は出さない
        onContextMenu={preventTouchMenu}
        // iPhone のリンクのプレビューと文字の選択は出さない（SC-05 のカードと同じ、D-222）
        className={`${className} select-none [-webkit-touch-callout:none]`}
      >
        {children}
      </AppLink>
      {preview && (
        <PublicListPreviewDialog
          publicListId={publicListId}
          load={preview}
          href={href}
          title={title}
          onClose={closePreview}
        />
      )}
    </>
  );
}
