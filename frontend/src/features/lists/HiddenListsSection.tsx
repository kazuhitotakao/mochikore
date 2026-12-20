"use client";

import { useId, useRef, type MouseEvent, type Ref } from "react";
import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import type { PackingListSummary } from "@/types/api";
import { ListPreviewDialog } from "./ListPreviewDialog";
import { loadListPreview } from "./listPreviewLoad";
import { useLongPressPreview } from "./useLongPressPreview";

type Props = {
  // 非表示にしているリスト。一覧と同じ並び順で届く
  lists: PackingListSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 「一覧に戻す」。index は押した行の位置で、戻した後のカーソルの移し先を決めるのに使う
  onRestore: (list: PackingListSummary, index: number) => void;
  // リスト名・長押しのプレビュー（D-253）を押してリストを開くとき。押した所が開くリンクかは受け取り側で見る
  onOpenList: (event: MouseEvent<HTMLElement>) => void;
  toggleRef: Ref<HTMLButtonElement>;
  rowsRef: Ref<HTMLUListElement>;
};

/**
 * SC-05・D-238：一覧から非表示にしたリストを、リストの一覧の下にたたんで並べる。
 * 検索・カテゴリーの絞り込み（D-206）にかかわらず全部出し、リスト名からリストの内容（SC-07）を開ける。
 * 削除・抜けるは、一覧に戻してからカードの「…」・左スワイプで行う。
 * D-253（利用者が案から選んだ）：指で長押しすると、カードと同じ中身のプレビュー（SC-05-14）を出す。
 */
export function HiddenListsSection({
  lists,
  open,
  onOpenChange,
  onRestore,
  onOpenList,
  toggleRef,
  rowsRef,
}: Props) {
  const contentId = useId();

  return (
    <section className="flex flex-col gap-2">
      {/* グループをたたむ矢印（D-110）と同じ向き。開いているときは下向き、たたんだときは右向き */}
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => onOpenChange(!open)}
        className="-ml-1 flex min-h-11 items-center gap-1 self-start rounded-lg pr-2 pl-1 text-sm font-medium text-muted press-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon
          name="chevron"
          className={`size-5 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
        非表示のリスト（{lists.length}件）
      </button>
      <div id={contentId}>
        {open && (
          // リスト名と、長押しのプレビュー（D-253）のどちらから開いても、戻ったときに開いたままにする
          <ul
            ref={rowsRef}
            onClickCapture={onOpenList}
            className="flex flex-col card"
          >
            {lists.map((list, index) => (
              <HiddenListRow
                key={list.id}
                list={list}
                onRestore={() => onRestore(list, index)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * 非表示のリストの1行。D-253：指で押したまま動かさずに0.7秒たつと、カード（SC-05-4）と同じ中身のプレビューを出す
 * （0.3秒から読み始める、D-226。マウス・キーボードでは出さない）。「一覧に戻す」を押したときは出さない。
 * 並べ替え・左スワイプはないので、出した後に指を動かしても何もしない
 */
function HiddenListRow({
  list,
  onRestore,
}: {
  list: PackingListSummary;
  onRestore: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const href = `/lists/${list.id}`;
  const listBadges = {
    category: list.category.name,
    isPublic: list.is_public,
    hasShareLink: list.has_share_link,
    isCollaborating: !list.is_owner || list.member_count > 0,
    isInviting: list.is_inviting,
  };
  const {
    preview,
    closePreview,
    startHold,
    trackHold,
    releaseHold,
    preventTouchMenu,
  } = useLongPressPreview({
    container: row,
    load: () => loadListPreview(list.id),
    sortable: false,
  });

  return (
    <li className="border-b border-line-soft last:border-b-0">
      {/* プレビューは行の外（li の中）に出す。プレビューの中の指の動きを、この行の長押しとして受けないため */}
      <div
        ref={row}
        onPointerDown={(event) =>
          startHold(
            event,
            event.target instanceof Element &&
              event.target.closest("[data-restore-list]") !== null,
          )
        }
        onPointerMove={(event) => {
          trackHold(event);
        }}
        onPointerUp={releaseHold}
        onPointerCancel={releaseHold}
        // 指の長押しはプレビューに使うので、端末のメニュー（Android のリンクのメニュー）・文字の選択・iPhone のリンクの案内は出さない
        onContextMenu={preventTouchMenu}
        className="flex items-center gap-3 py-1 pr-2 pl-4 select-none [-webkit-touch-callout:none]"
      >
        <AppLink
          href={href}
          onClick={() =>
            rememberOpeningTitle(href, { title: list.title, listBadges })
          }
          className="min-w-0 flex-1 rounded-lg py-2.5 wrap-break-word press-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {/* D-218：ピン留めしたまま隠したリストは、カードと同じくピンの印を出す */}
          {list.is_pinned && (
            <span
              title="ピン留め中"
              className="mr-1 inline-block align-[-0.125em] text-brand"
            >
              <Icon name="pin" className="size-4" />
              <span className="sr-only">ピン留め中</span>
            </span>
          )}
          {list.title}
        </AppLink>
        <button
          type="button"
          data-restore-list
          aria-label={`${list.title}を一覧に戻す`}
          onClick={onRestore}
          className="shrink-0 btn-outline btn-sm"
        >
          一覧に戻す
        </button>
      </div>
      {/* SC-05-14・D-253：指の長押しで出す中身のプレビュー（カードと同じ） */}
      {preview && (
        <ListPreviewDialog
          listId={list.id}
          load={preview}
          title={list.title}
          listBadges={listBadges}
          onClose={closePreview}
        />
      )}
    </li>
  );
}
