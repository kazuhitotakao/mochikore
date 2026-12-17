"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AppLink } from "@/components/AppLink";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon } from "@/components/Icon";
import { focusReopenedMenu, useInputModality } from "@/components/menuFocus";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { loadListPreview } from "@/features/lists/listPreviewLoad";
import { MENU_ITEM, MenuLabel, MenuSection } from "@/features/lists/ListMenu";
import {
  SwipeDeleteLayer,
  type SwipeAction,
} from "@/features/lists/SwipeDeleteLayer";
import { UncheckedItemsCount } from "@/features/lists/UncheckedItemsCount";
import { useLongPressPreview } from "@/features/lists/useLongPressPreview";
import {
  SWIPE_ACTION_WIDTH,
  useSwipeToDelete,
} from "@/features/lists/useSwipeToDelete";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { CombinedView, PackingListSummary } from "@/types/api";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import { CombinedViewDialog } from "./CombinedViewDialog";
import { CombinedViewPreviewDialog } from "./CombinedViewPreviewDialog";
import { combinedViewPath } from "./returnPath";

// 確認・編集のダイアログで「キャンセル」を押した後に、カーソルを戻す「…」の項目
type MenuItemKey = "edit" | "delete";

// 一覧から外れた理由。gone は、ほかの画面で先に削除されていたとき
export type CombinedViewRemovedReason = "deleted" | "gone";

type Props = {
  view: CombinedView;
  // 編集で選べるリスト（自分のリスト一覧と同じ順）
  lists: PackingListSummary[];
  uncheckedItemsCount: number;
  // D-105：左スワイプで「削除」などのボタンを出しているカードか（D-190）。開けるのは1枚だけなので、親が持つ
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onRemoved: (reason: CombinedViewRemovedReason) => void;
  onSaved: () => void;
  // D-171：「手動で並べ替え」のときだけ、カードを押したまま上下に動かして並べ替えられる（リストのカードと同じ）
  sortable: boolean;
};

// カードと中のリンクの角丸（globals.css の card と同じ）。左スワイプで出す赤い「削除」の角もそろえる
const CARD_RADIUS = "rounded-[0.875rem]";

/**
 * SC-05-9 まとめ表示のカード（F-37、D-124）。押すとまとめ表示（SC-20）を開き、右上の「…」から編集・削除ができる。
 * スマホでは左にスワイプしても削除できる（リストのカードと同じ、D-105・D-120）。
 * D-190（利用者の指示）：指の端末では「…」を出さず、「編集」「削除」を左スワイプのボタンに並べる。
 * 消してもリストと持ち物は残るが、まとめ表示は戻せないので確認する。
 * D-234（利用者が案から選んだ）：指で長押しすると、リストのカードと同じく中身のプレビューを出す（SC-05-14）。
 */
export function CombinedViewCard({
  view,
  lists,
  uncheckedItemsCount,
  swipeOpen,
  onSwipeOpenChange,
  onRemoved,
  onSaved,
  sortable,
}: Props) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainer = useRef<HTMLDivElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuContainer, menuOpen, closeMenu);
  useInputModality();
  // 削除の確認。「…」から開いたときは「キャンセル」で「…」へ戻す（D-73）
  const [confirming, setConfirming] = useState<"menu" | "swipe" | null>(null);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const focusAfterReopen = useRef<MenuItemKey | null>(null);
  // D-190：編集のダイアログを「…」から開いたか。「キャンセル」で「…」へ戻すのは「…」から開いたときだけ
  const [editFromMenu, setEditFromMenu] = useState(false);
  // 「…」を開いている間・確認や編集のダイアログを出している間は、並べ替えも横に引くこともしない
  const busy = menuOpen || confirming !== null || editing || sending;
  // D-171：カードそのものを持ち手にする（リストのカード OwnListCard と同じ、D-170）。キーボードはカードにカーソルがあるときだけ持ち上げ、
  // 中のリンク・「…」での Enter・スペースキーは、それぞれの操作に使う
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: view.id,
    disabled: !sortable || busy,
    attributes: {
      role: "listitem",
      roleDescription: "並べ替えできるまとめ表示",
    },
  });
  const setCardRef = useCallback(
    (node: HTMLLIElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  // D-190（利用者の指示）：指の端末で左スワイプの右端に並べるボタン。「…」と同じ操作で、右端は削除
  const swipeActions: SwipeAction[] = [
    {
      key: "edit",
      label: "編集",
      ariaLabel: `${view.name}を編集`,
      icon: "edit",
      tone: "deep",
      onSelect: () => openEdit(false),
    },
    {
      key: "delete",
      label: "削除",
      ariaLabel: `${view.name}を削除`,
      icon: "trash",
      tone: "danger",
      onSelect: () => openConfirm("swipe"),
    },
  ];
  const swipeContainer = useRef<HTMLDivElement>(null);
  // D-234：指の長押しで出す中身のプレビュー（リストのカードと同じ、D-222・D-226）。
  // preview は、出している間の各リストの中身の読み込み
  const {
    preview,
    closePreview,
    startHold,
    trackHold,
    releaseHold,
    preventTouchMenu,
  } = useLongPressPreview({
    container: swipeContainer,
    load: () => view.lists.map((list) => loadListPreview(list.id, view.id)),
    sortable,
  });
  const swipe = useSwipeToDelete({
    container: swipeContainer,
    // プレビューを出している間は横に引かない（リストのカードと同じ）
    disabled: busy || preview !== null,
    actionsWidth: swipeActions.length * SWIPE_ACTION_WIDTH,
    // D-171：手動で並べ替えでは、リストのカードと同じく0.3秒押してから（D-179）動かすと並べ替えにする。
    // ほかの並び順では並べ替えがないので、押してから少し間をおいて引いても横に動かす（D-120）
    dragOnHold: sortable,
    open: swipeOpen,
    onOpenChange: onSwipeOpenChange,
    // 長く引いて離したときも、消す前に確認する
    onLongPull: () => openConfirm("swipe"),
  });

  // D-189：子のダイアログを閉じた後、キーボード操作のときだけ項目に枠を出す。
  useEffect(() => {
    const item = focusAfterReopen.current;
    if (!menuOpen || !item) return;
    focusAfterReopen.current = null;
    focusReopenedMenu(
      menuPanel.current,
      menuPanel.current?.querySelector<HTMLElement>(
        `[data-menu-item="${item}"]`,
      ),
    );
  }, [menuOpen]);

  function reopenMenu(item: MenuItemKey) {
    focusAfterReopen.current = item;
    setMenuOpen(true);
  }

  function openEdit(fromMenu: boolean) {
    setEditFromMenu(fromMenu);
    setMenuOpen(false);
    setEditing(true);
  }

  function openConfirm(from: "menu" | "swipe") {
    setMenuOpen(false);
    setError(null);
    setConfirming(from);
  }

  // API-69：まとめ表示だけを消す。一覧から外れるとこのカードも消えるので、送信中のまま親へ渡す（二重に送らない）
  async function handleDelete() {
    setSending(true);
    setError(null);
    try {
      await clientApi<void>(`/combined-views/${view.id}`, { method: "DELETE" });
      onRemoved("deleted");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // ほかの画面で先に削除されていたら、一覧から外して読み直す（D-43）
      if (failure instanceof ApiError && failure.status === 404) {
        onRemoved("gone");
        return;
      }
      setError(NETWORK_ERROR_MESSAGE);
      setSending(false);
    }
  }

  return (
    <li
      ref={setCardRef}
      // 並べ替えられるときだけ、カードにカーソルを置けるようにし、持ち上げる操作を受ける
      {...(sortable ? { ...attributes, ...listeners } : {})}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // D-171：動かしている間は、ほかのカードより手前に出して影を付ける。
      // iPhone のリンクのプレビューと文字の選択は、並び順にかかわらず出さない（リストのカードと同じ、OwnListCard）
      className={`${CARD_RADIUS} select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isDragging ? "relative z-20 shadow-md" : ""}`}
    >
      {/* 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる */}
      <div
        ref={swipeContainer}
        className={`relative touch-pan-y touch-pinch-zoom ${CARD_RADIUS} ${swipe.offset < 0 ? "overflow-hidden" : ""}`}
      >
        <SwipeDeleteLayer
          visible={swipe.offset < 0}
          open={swipe.isOpen}
          offset={swipe.offset}
          longPull={swipe.longPull}
          swiping={swipe.swiping}
          radiusClassName={CARD_RADIUS}
          actions={swipeActions}
          onClose={() => onSwipeOpenChange(false)}
        />
        <div
          {...swipe.handlers}
          onPointerDown={(event) => {
            // 左に引いたボタンを出している・「…」やダイアログを出している間は、プレビューを出さない
            startHold(event, busy || swipe.offset !== 0);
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
          // 指の長押しは中身のプレビューに使うので、端末のメニュー（Android のリンクのメニュー）は出さない
          onContextMenu={preventTouchMenu}
          style={
            swipe.offset < 0
              ? { transform: `translateX(${swipe.offset}px)` }
              : undefined
          }
          // D-151：押している間はカード全体の地を濃くする。スワイプで動かしている間は付けない
          className={`relative flex items-start card hover:border-line-strong ${swipe.swiping || isDragging ? "" : "press-card"}`}
        >
          {/* D-148：行き先に骨組み（loading.tsx）があるので、先読みは骨組みまでで、ページの読み込み（D-36）は押してから行う。
              骨組みの見出しには、押したまとめ表示の名前を出す */}
          <AppLink
            href={combinedViewPath(view.id)}
            onClick={() =>
              rememberOpeningTitle(combinedViewPath(view.id), {
                title: view.name,
                listCount: view.lists.length,
              })
            }
            data-combined-view-link
            data-card-link
            // D-190：指の端末では右の「…」を出さないので、右にも同じ余白をとる
            className={`flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 pointer-coarse:pr-4 ${CARD_RADIUS} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
          >
            {/* 縦に並んだ2枚のカードの印で、1つのリストではないことを形でも示す */}
            <Icon
              name="combined"
              className="mt-0.5 size-5 shrink-0 text-brand"
            />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1 font-medium wrap-break-word">
                  {view.name}
                </span>
                <UncheckedItemsCount count={uncheckedItemsCount} />
              </span>
              <span className="text-sm wrap-break-word text-muted">
                {view.lists.length > 0
                  ? view.lists.map((list) => list.title).join("・")
                  : "表示できるリストがありません"}
              </span>
            </span>
          </AppLink>

          {/* リストのカードと同じく、右上に「…」を置く。D-190：指の端末では見せず（操作は左スワイプ）、
              幅を取らないよう右上に重ねて、読み上げでは今までどおり押せるよう残す */}
          <div
            ref={menuContainer}
            className="relative shrink-0 p-0.5 pointer-coarse:absolute pointer-coarse:top-0 pointer-coarse:right-0"
          >
            <button
              type="button"
              aria-label={`${view.name}の操作`}
              aria-expanded={menuOpen}
              aria-controls={menuId}
              disabled={sending}
              onClick={() => setMenuOpen((open) => !open)}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 pointer-coarse:sr-only pointer-coarse:min-h-0 pointer-coarse:min-w-0"
            >
              …
            </button>
            {menuOpen && (
              <div
                id={menuId}
                ref={menuPanel}
                tabIndex={-1}
                className="absolute right-0 z-30 mt-1 flex w-64 flex-col menu py-1 outline-none"
              >
                <MenuSection>
                  <li>
                    <button
                      type="button"
                      data-menu-item="edit"
                      onClick={() => openEdit(true)}
                      className={MENU_ITEM}
                    >
                      <MenuLabel icon="edit">まとめ表示を編集</MenuLabel>
                    </button>
                  </li>
                </MenuSection>
                <MenuSection divided>
                  <li>
                    <button
                      type="button"
                      data-menu-item="delete"
                      onClick={() => openConfirm("menu")}
                      className={`${MENU_ITEM} text-danger`}
                    >
                      <MenuLabel icon="trash" danger>
                        まとめ表示を削除
                      </MenuLabel>
                    </button>
                  </li>
                </MenuSection>
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        title="まとめ表示の削除"
        message={`「${view.name}」を削除しますか？`}
        caution="※ 元のリストや項目は削除されません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={sending}
        destructive
        error={error}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          const from = confirming;
          setConfirming(null);
          if (from === "menu") reopenMenu("delete");
        }}
      />

      {/* SC-05-14・D-234：指の長押しで出す中身のプレビュー */}
      {preview && (
        <CombinedViewPreviewDialog
          view={view}
          loads={preview}
          onClose={closePreview}
        />
      )}

      {editing && (
        <CombinedViewDialog
          view={view}
          initialListIds={view.lists.map((list) => list.id)}
          lists={lists}
          onCancel={() => {
            setEditing(false);
            if (editFromMenu) reopenMenu("edit");
          }}
          onSaved={() => {
            setEditing(false);
            onSaved();
          }}
        />
      )}
    </li>
  );
}
