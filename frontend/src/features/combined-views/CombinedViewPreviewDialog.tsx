"use client";

import { useEffect, useState } from "react";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { newestSeenList, snapshotKey } from "@/features/lists/listSnapshot";
import {
  PreviewDialog,
  PreviewError,
  PreviewLoading,
  UncheckedItemsPreview,
} from "@/features/lists/ListPreviewDialog";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import type { CombinedView, PackingListDetail } from "@/types/api";
import { combinedViewPath } from "./returnPath";

type Props = {
  view: CombinedView;
  // D-226：各リストの中身の読み込み（API-07、view.lists と同じ順）。長押しの途中から読み始めたもの（listPreviewLoad）
  loads: Promise<PackingListDetail>[];
  onClose: () => void;
};

// リストごとの中身。gone は、ほかの画面で削除された・共同編集から外されたリスト（SC-20 と同じく出さない）
type Entry = PackingListDetail | "gone" | null;

/**
 * SC-05-14・D-234（利用者が案から選んだ）：まとめ表示のカードを指で長押ししたときに出す、中身ののぞき見。
 * 並べたリストの名前を見出しにして、それぞれのチェックしていない項目をリストのプレビュー（D-222）と同じ形で続ける。
 * 見るだけで、押すとまとめ表示（SC-20）を開き、外を押すと閉じる。
 * 前に開いた・のぞいたリストは、覚えている内容（D-148・D-226）をすぐ出してから読み直した内容に替える。
 */
export function CombinedViewPreviewDialog({ view, loads, onClose }: Props) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const [entries, setEntries] = useState<Entry[]>(() =>
    view.lists.map(
      (list) =>
        newestSeenList([snapshotKey(list.id), snapshotKey(list.id, view.id)]) ??
        null,
    ),
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const settle = (index: number, entry: Entry) =>
      setEntries((before) =>
        before.map((known, at) => (at === index ? entry : known)),
      );
    loads.forEach((load, index) => {
      load
        .then((fresh) => {
          if (current) settle(index, fresh);
        })
        .catch((failure: unknown) => {
          if (!current || redirectIfAuthError(failure)) return;
          // 共通9：見られなくなったリストは、まとめ表示（SC-20）と同じく出さない（D-43）
          if (failure instanceof ApiError && failure.status === 404) {
            settle(index, "gone");
            return;
          }
          setError(NETWORK_ERROR_MESSAGE);
        });
    });
    return () => {
      current = false;
    };
  }, [loads, redirectIfAuthError]);

  const href = combinedViewPath(view.id);
  const shown = view.lists.flatMap((list, index) => {
    const entry = entries[index];
    return entry === "gone" ? [] : [{ id: list.id, title: list.title, entry }];
  });

  return (
    <PreviewDialog
      href={href}
      title={view.name}
      onOpen={() =>
        rememberOpeningTitle(href, {
          title: view.name,
          listCount: view.lists.length,
        })
      }
      onClose={onClose}
    >
      {error ? (
        <PreviewError message={error} />
      ) : shown.length === 0 ? (
        // カードの「表示できるリストがありません」と同じ
        <p className="pt-3 text-muted">表示できるリストがありません。</p>
      ) : (
        shown.map(({ id, title, entry }, index) => (
          // SC-20 と同じく、リスト名の下に線を引く。リストの間は線でなく間を空けて、グループと未分類の間の線と見分ける
          <section key={id} className={index > 0 ? "mt-6" : undefined}>
            {/* 読んだ後は今のリスト名（カードを出した後に名前を変えていても合わせる） */}
            <h3 className="border-b border-line pt-3 pb-2 font-bold wrap-break-word">
              {entry ? entry.title : title}
            </h3>
            {entry ? (
              <UncheckedItemsPreview list={entry} groupHeading="h4" />
            ) : (
              <PreviewLoading rows={2} />
            )}
          </section>
        ))
      )}
    </PreviewDialog>
  );
}
