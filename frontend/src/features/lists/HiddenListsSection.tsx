"use client";

import { useId, useRef, useState, type MouseEvent, type Ref } from "react";
import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import type { PackingListSummary } from "@/types/api";
import { ListPreviewDialog } from "./ListPreviewDialog";
import {
  ListRemovalDialogs,
  type RemovalKind,
  type RemovedReason,
  useListRemoval,
} from "./ListRemoval";
import { loadListPreview } from "./listPreviewLoad";
import { SwipeDeleteLayer } from "./SwipeDeleteLayer";
import { swipeActionsOf } from "./SwipeDeleteRow";
import { useLongPressPreview } from "./useLongPressPreview";
import { SWIPE_ACTION_WIDTH, useSwipeToDelete } from "./useSwipeToDelete";

type Props = {
  // 非表示にしているリスト。一覧と同じ並び順で届く
  lists: PackingListSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 「一覧に戻す」。index は押した行の位置で、戻した後のカーソルの移し先を決めるのに使う
  onRestore: (list: PackingListSummary, index: number) => void;
  // D-257：削除・抜けるで行から外れたとき。index は外れた行の位置（カーソルの移し先に使う）
  onRemoved: (
    list: PackingListSummary,
    index: number,
    reason: RemovedReason,
  ) => void;
  // D-105：左スワイプでボタンを出している行。開けるのはカードと合わせて1つだけなので、親が持つ
  swipeOpenId: number | null;
  onSwipeOpenChange: (listId: number, open: boolean) => void;
  // リスト名・長押しのプレビュー（D-253）を押してリストを開くとき。押した所が開くリンクかは受け取り側で見る
  onOpenList: (event: MouseEvent<HTMLElement>) => void;
  toggleRef: Ref<HTMLButtonElement>;
  rowsRef: Ref<HTMLUListElement>;
};

/**
 * SC-05・D-238：一覧から非表示にしたリストを、リストの一覧の下にたたんで並べる。
 * 検索・カテゴリーの絞り込み（D-206）にかかわらず全部出し、リスト名からリストの内容（SC-07）を開ける。
 * D-253（利用者が案から選んだ）：指で長押しすると、カードと同じ中身のプレビュー（SC-05-14）を出す。
 * D-257（利用者が案から選んだ）：一覧に戻さずに削除（参加しているリストは抜ける）できる。カードと同じく、
 * 指の端末は左スワイプ、パソコンは行の右の「…」から。確認もカードと同じ（SC-05-7・8）
 */
export function HiddenListsSection({
  lists,
  open,
  onOpenChange,
  onRestore,
  onRemoved,
  swipeOpenId,
  onSwipeOpenChange,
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
                first={index === 0}
                last={index === lists.length - 1}
                swipeOpen={swipeOpenId === list.id}
                onSwipeOpenChange={(next) => onSwipeOpenChange(list.id, next)}
                onRestore={() => onRestore(list, index)}
                onRemoved={(reason) => onRemoved(list, index, reason)}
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
 * （0.3秒から読み始める、D-226。マウス・キーボードでは出さない）。「一覧に戻す」・「…」を押したときは出さない。
 * 並べ替えはないので、出した後に指を動かしても何もしない。
 * D-257：左スワイプで右端に赤い「削除」（参加しているリストは「抜ける」）を出し、長く引いて離しても確認を出す（D-190）
 */
function HiddenListRow({
  list,
  first,
  last,
  swipeOpen,
  onSwipeOpenChange,
  onRestore,
  onRemoved,
}: {
  list: PackingListSummary;
  // 枠（card）の角に合わせて、左スワイプでずらす中身の角を丸める
  first: boolean;
  last: boolean;
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onRestore: () => void;
  onRemoved: (reason: RemovedReason) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // 確認を「…」から開いたか。「キャンセル」で「…」を開き直すのは「…」から開いたときだけ（D-189・D-190）
  const [dialogFromMenu, setDialogFromMenu] = useState(false);
  const removal = useListRemoval(list, onRemoved);
  const busy = menuOpen || removal.confirming !== null || removal.sending;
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

  function openRemoval(kind: RemovalKind, fromMenu: boolean) {
    setDialogFromMenu(fromMenu);
    removal.open(kind);
  }

  // カードの「…」の削除・抜けると同じ言葉（SC-05-6・8）。スワイプのボタンは短い言葉にする（D-190）
  function menuItems(fromMenu: boolean): RowMenuItem[] {
    return [
      list.is_owner
        ? {
            key: "delete",
            label: "このリストを削除",
            icon: "trash",
            danger: true,
            swipe: {
              label: "削除",
              ariaLabel: `${list.title}を削除`,
              tone: "danger",
            },
            onSelect: () => openRemoval("delete", fromMenu),
          }
        : {
            key: "leave",
            label: "このリストから抜ける",
            icon: "leave",
            danger: true,
            swipe: {
              label: "抜ける",
              ariaLabel: `${list.title}から抜ける`,
              tone: "danger",
            },
            onSelect: () => openRemoval("leave", fromMenu),
          },
    ];
  }
  const swipeActions = swipeActionsOf(menuItems(false));
  const swipe = useSwipeToDelete({
    container: row,
    // プレビュー・「…」・確認を出している間は横に引かない
    disabled: busy || preview !== null,
    actionsWidth: swipeActions.length * SWIPE_ACTION_WIDTH,
    // 並べ替えがないので、押してから少し間をおいて引いても横に動かす（カードと同じ、D-120）
    dragOnHold: false,
    open: swipeOpen,
    onOpenChange: onSwipeOpenChange,
    // 長く引いて離したときも、消す（抜ける）前に確認する（D-105）
    onLongPull: () => swipeActions.at(-1)?.onSelect?.(),
  });
  // 枠の内側の角（枠の角丸 0.875rem から線の 1px を引いた分）
  const radius = `${first ? "rounded-t-[0.8125rem]" : ""} ${last ? "rounded-b-[0.8125rem]" : ""}`;

  return (
    // D-260：削除・抜けた後に「元に戻す」で戻したとき、この行へカーソルを移す目印
    <li
      data-hidden-list={list.id}
      className="border-b border-line-soft last:border-b-0"
    >
      {/* 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる */}
      <div
        ref={row}
        className={`relative touch-pan-y touch-pinch-zoom ${radius} ${swipe.offset < 0 ? "overflow-hidden" : ""}`}
      >
        <SwipeDeleteLayer
          visible={swipe.offset < 0}
          open={swipe.isOpen}
          offset={swipe.offset}
          longPull={swipe.longPull}
          swiping={swipe.swiping}
          actions={swipeActions}
          // 確認を出す前に閉じる。「キャンセル」を押したときに、開いたまま残さない
          onClose={() => onSwipeOpenChange(false)}
        />
        {/* 行の中身だけを横にずらし、下の赤い「削除」を見せる。プレビューは行の外（li の中）に出す */}
        <div
          {...swipe.handlers}
          onPointerDown={(event) => {
            // 「一覧に戻す」「…」を押したとき・ボタンを出している・確認などを出している間は、プレビューを出さない
            startHold(
              event,
              busy ||
                swipe.offset !== 0 ||
                (event.target instanceof Element &&
                  event.target.closest(
                    "[data-restore-list], [data-no-drag]",
                  ) !== null),
            );
            swipe.handlers.onPointerDown(event);
          }}
          onPointerMove={(event) => {
            if (!trackHold(event)) swipe.handlers.onPointerMove(event);
          }}
          onPointerUp={() => {
            releaseHold();
            swipe.handlers.onPointerUp();
          }}
          onPointerCancel={() => {
            releaseHold();
            swipe.handlers.onPointerCancel();
          }}
          // 指の長押しはプレビューに使うので、端末のメニュー（Android のリンクのメニュー）・文字の選択・iPhone のリンクの案内は出さない
          onContextMenu={preventTouchMenu}
          style={
            swipe.offset < 0
              ? { transform: `translateX(${swipe.offset}px)` }
              : undefined
          }
          className={`relative flex items-center gap-3 bg-white py-1 pr-2 pl-4 select-none [-webkit-touch-callout:none] ${radius} ${swipe.swiping ? "" : "transition-transform duration-200"}`}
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
            disabled={removal.sending}
            onClick={onRestore}
            className="shrink-0 btn-outline btn-sm"
          >
            一覧に戻す
          </button>
          {/* D-257：パソコンは「…」から削除・抜ける。指の端末では見せず（左スワイプ）、読み上げでは押せるよう残す（D-190） */}
          <RowMenu
            label={`${list.title}の操作`}
            open={menuOpen}
            onOpenChange={setMenuOpen}
            disabled={removal.sending}
            hideOnTouch
            items={menuItems(true)}
          />
        </div>
      </div>

      {/* SC-05-7・8：「…」から開いたときだけ、「キャンセル」で「…」を開き直す（D-73・D-189） */}
      <ListRemovalDialogs
        list={list}
        removal={removal}
        onCancel={() => {
          if (dialogFromMenu) setMenuOpen(true);
        }}
      />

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
