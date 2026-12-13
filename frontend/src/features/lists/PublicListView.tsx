"use client";

import { AppLink } from "@/components/AppLink";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import type {
  ItemImportResult,
  PublicLikeState,
  PublicPackingListDetail,
} from "@/types/api";
import { AuthorChip } from "./AuthorChip";
import { CopyPublicListButton } from "./CopyPublicListButton";
import { LikeButton } from "./LikeButton";
import { PublicListContent } from "./PublicListContent";
import { PublicListMenu } from "./PublicListMenu";
import type { TextSource } from "./listText";
import { TransferItemsDialog } from "./TransferItemsDialog";
import { useVerifiedUserGate } from "./useVerifiedUserGate";

// 02_画面配置 共通4：結果の通知は数秒で消す
const NOTICE_DURATION_MS = 5000;

type Props = {
  list: PublicPackingListDetail;
  // 自分用にコピー（API-17・49）と、選んで取り込む（API-53・54）の送り先
  copyPath: string;
  importPath: string;
  loggedIn: boolean;
  emailVerified: boolean;
  // 本文の上の「←」（SC-11）。SC-18 には置かない（D-114）
  before?: ReactNode;
  // D-230：SC-11 の「←」の行き先。公開した本人が「…」から削除した後に戻る
  backHref?: string;
  // 右上の「…」。SC-11-5 は「←」の行の右端に（このページを送る・リンクをコピー・テキストでコピー・通報する）。
  // SC-18 はリスト名の行の右端に「テキストでコピー」だけ（限定公開のリンクは所有者が渡す相手を決めるため、D-114・D-160）
  menu: "public" | "shared";
  // D-203：いいねを保存できたとき（SC-11）。使い回したときに出す内容として覚える
  onLikeSaved?: (state: PublicLikeState) => void;
};

/**
 * 公開リスト詳細（SC-11）と限定公開のリスト（SC-18）の本文と画面下（F-33、D-118）。
 * ふだんは「選んで取り込む」と「自分用にコピー」。選んでいる間は「n件選択中」「キャンセル」「自分のリストへ」。
 */
export function PublicListView({
  list,
  copyPath,
  importPath,
  loggedIn,
  emailVerified,
  before,
  backHref,
  menu,
  onLikeSaved,
}: Props) {
  const requireVerifiedUser = useVerifiedUserGate(loggedIn, emailVerified);
  const [selecting, setSelecting] = useState(false);
  // D-154：SC-11 のリスト名。上に残した「←」の行の下に隠れたら、行の中にリスト名を出す
  const headingId = useId();
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  // 取り込み先を選んでいる間。開いたときに選んでいた持ち物を保つ
  const [importing, setImporting] = useState<number[] | null>(null);
  // 取り込んだときは取り込み先を「開く」を添える。リンクのコピー・通報を送ったときは文だけ
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(
    null,
  );

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // 選んだ持ち物のID。取り込み先では Laravel が元の並び順（sort_order）に並べ直して入れる（D-118）
  const orderedIds = list.items
    .map((item) => item.id)
    .filter((id) => selectedIds.has(id));

  // D-160：「テキストでコピー」の中身。公開リストはチェックの状態を持たない（D-32）
  const textSource: TextSource = {
    title: list.title,
    groups: list.groups,
    items: list.items.map((item) => ({ ...item, is_checked: false })),
  };
  const menuButton = (
    <PublicListMenu
      listId={list.id}
      listTitle={list.title}
      onNotice={(text) => setNotice({ text })}
      textSource={textSource}
      textOnly={menu === "shared"}
      isOwner={menu === "public" && list.is_owner === true}
      backHref={backHref}
    />
  );

  // D-203：SC-11 の説明の下。公開した本人にはボタンを出さず、数だけを出す。0 の数は出さない
  const reactions = menu === "public" &&
    list.likes_count !== undefined &&
    list.copies_count !== undefined && (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {list.is_owner ? (
          list.likes_count > 0 && (
            <span className="inline-flex items-center gap-1 text-sm text-muted tabular-nums">
              <Icon name="heart" className="size-4" />
              <span className="sr-only">いいね</span>
              {list.likes_count}
            </span>
          )
        ) : (
          <LikeButton
            publicListId={list.id}
            liked={list.is_liked ?? false}
            count={list.likes_count}
            loggedIn={loggedIn}
            emailVerified={emailVerified}
            onSaved={(state) => onLikeSaved?.(state)}
            onError={(text) => setNotice({ text })}
          />
        )}
        {list.copies_count > 0 && (
          <span className="inline-flex items-center gap-1 text-sm text-muted">
            <Icon name="copy" className="size-4" />
            {list.copies_count}人がコピー
          </span>
        )}
      </div>
    );

  function stopSelecting() {
    setSelecting(false);
    setSelectedIds(new Set());
  }

  function toggle(itemIds: number[]) {
    setSelectedIds((current) => {
      const next = new Set(current);
      const allSelected = itemIds.every((id) => current.has(id));
      for (const id of itemIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function handleImported(result: ItemImportResult) {
    setImporting(null);
    stopSelecting();
    // D-118：今の画面に残り、取り込み先を「開く」リンクを添える
    setNotice({
      text: `${result.count}件を「${result.list.title}」に取り込みました。`,
      href: `/lists/${result.list.id}`,
    });
  }

  return (
    <>
      <main className="flex flex-col gap-6 pt-8 pb-44">
        {menu === "public" && (
          // SC-11-5（利用者の指示）：「←」の行の右端に「…」を置く。SC-07 と同じく、
          // 「…」は「←」の丸と同じ44pxの高さで、中央をそろえる（D-73・D-162）。
          // D-154（利用者の指示）：この行はスクロールしても画面の上に残し、リスト名が隠れたら行にリスト名を出す。
          // 上に残ったときの上下の余白（8px）は、今までの位置を変えないよう負の余白と組にする
          <PinnedTopRow
            className="-mt-2 -mb-4 items-start py-2"
            back={before}
            middle={
              list.author_display_name && (
                <div className="flex justify-end">
                  <AuthorChip name={list.author_display_name} />
                </div>
              )
            }
            heading={{ id: headingId, title: list.title }}
            end={menuButton}
          />
        )}
        <PublicListContent
          mode={menu === "shared" ? "limited" : "general"}
          headingId={menu === "public" ? headingId : undefined}
          // SC-18・D-160：「←」の行がないので、「…」はリスト名の行の右端に置く（リスト名は今までどおりいちばん上）。
          // 押せる範囲（44px）は上下に重ね、リスト名の1行目（32px）と中央をそろえる
          titleAside={
            menu === "shared" && (
              <div className="-my-1.5 shrink-0">{menuButton}</div>
            )
          }
          list={list}
          reactions={reactions}
          selection={selecting ? { selectedIds, onToggle: toggle } : undefined}
        />
      </main>

      <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background sm:border-x">
        <div className="flex flex-col gap-2 px-5 py-3">
          {notice && (
            // D-191：「開く」は小さなボタンにし、文の右に並べる（入らなければ次の行）
            <p
              role="status"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
            >
              {notice.text}
              {notice.href && (
                <AppLink
                  href={notice.href}
                  prefetch={false}
                  className="btn-outline btn-sm tap-target"
                >
                  開く
                </AppLink>
              )}
            </p>
          )}
          {selecting ? (
            // SC-11-8：選んだ件数と「キャンセル」「自分のリストへ」。0件のときは先へ進めない。
            // 選ぶ表示を終えるボタンも、取りやめる操作として「キャンセル」にそろえる（D-73、利用者の指示）
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <p role="status">{orderedIds.length}件選択中</p>
              <div className="ml-auto flex shrink-0 gap-3">
                <button
                  type="button"
                  onClick={stopSelecting}
                  disabled={importing !== null}
                  className="btn-outline"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => setImporting(orderedIds)}
                  disabled={importing !== null || orderedIds.length === 0}
                  className="btn-primary"
                >
                  自分のリストへ
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* D-118：「自分用にコピー」の上に置く。押した時点でログイン・メール認証を確かめる */}
              <button
                type="button"
                onClick={() => {
                  if (!requireVerifiedUser()) return;
                  setNotice(null);
                  setSelecting(true);
                }}
                className="btn-outline"
              >
                選んで取り込む
              </button>
              <CopyPublicListButton
                copyPath={copyPath}
                loggedIn={loggedIn}
                emailVerified={emailVerified}
              />
            </>
          )}
        </div>
      </div>

      {/* SC-11-9：取り込み先を選ぶ。このダイアログが確認を兼ねる */}
      {importing && (
        <TransferItemsDialog<ItemImportResult>
          listId={list.id}
          listTitle={list.title}
          sourceIsPublication={importPath.startsWith("/public/")}
          itemIds={importing}
          mode="import"
          submitPath={importPath}
          onDone={handleImported}
          onCancel={() => setImporting(null)}
        />
      )}
    </>
  );
}
