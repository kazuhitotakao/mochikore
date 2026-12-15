"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AppLink } from "@/components/AppLink";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon } from "@/components/Icon";
import {
  focusMenuButton,
  focusReopenedMenu,
  useInputModality,
} from "@/components/menuFocus";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { CombinedViewDialog } from "@/features/combined-views/CombinedViewDialog";
import { combinedViewPath } from "@/features/combined-views/returnPath";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import type { PackingListSummary } from "@/types/api";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import { DuplicateListDialog } from "./DuplicateListDialog";
import { editHrefFromIndex } from "./editReturn";
import { ListBadges } from "./ListBadges";
import { ListPreviewDialog } from "./ListPreviewDialog";
import { loadListPreview } from "./listPreviewLoad";
import { MENU_ITEM, MenuLabel, MenuSection } from "./ListMenu";
import { SwipeDeleteLayer, type SwipeAction } from "./SwipeDeleteLayer";
import { UncheckedItemsCount } from "./UncheckedItemsCount";
import { useLongPressPreview } from "./useLongPressPreview";
import { fittedSwipeActionWidth, useSwipeToDelete } from "./useSwipeToDelete";

// 確認・複製のダイアログで「キャンセル」を押した後に、カーソルを戻す「…」の項目
type MenuItemKey = "edit" | "duplicate" | "combine" | "delete" | "leave";

// メニューに出す項目。all は「…」の全部、more は左スワイプの「その他」から開いたときで、スワイプに並べない編集・複製だけ（D-239）
type MenuScope = "all" | "more";

// 一覧から外れた理由。gone は、ほかの画面で先に削除された・メンバーから外されていたとき
export type RemovedReason = "deleted" | "left" | "gone";

type Props = {
  list: PackingListSummary;
  // D-105：左スワイプで「削除」などのボタンを出しているカードか（D-190）。開けるのは1枚だけなので、親が持つ
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
  onRemoved: (reason: RemovedReason) => void;
  onDuplicated: () => void;
  // D-218：ピン留めする（true）・外す（false）。一覧の並べ直しと保存は親が行う
  onPinChange: (pinned: boolean) => void;
  // D-238：自分の一覧から非表示にする。カードを一覧の下の「非表示のリスト」へ移すのと保存は親が行う
  onHide: () => void;
  // D-124：「まとめ表示を作る」で選べるリスト（自分が見られるリスト）。2件未満のときは null で、項目を出さない
  combineChoices: PackingListSummary[] | null;
  // まとめ表示がすでに10件あるか。ダイアログを開いた時点で案内する
  combinedLimitReached: boolean;
  // D-170：「手動で並べ替え」のときだけ、カードを押したまま上下に動かして並べ替えられる
  sortable: boolean;
  // D-170：カードの右下に出す日付。作成日の並び順では作成日、それ以外は更新日
  showCreatedDate: boolean;
};

// カードと中のリンクの角丸（globals.css の card と同じ）。左スワイプで出す赤い「削除」の角もそろえる
const CARD_RADIUS = "rounded-[0.875rem]";

/**
 * SC-05-4・6 自分のリストのカード（D-120）。押すとリストの内容（SC-07）へ移り、右上の「…」から
 * 編集・複製・削除ができる。スマホでは左にスワイプしても削除できる（持ち物の行と同じ、D-105）。
 * D-190（利用者の指示）：指の端末では「…」を出さず、「…」の操作を全部、左スワイプのボタンに並べる（削除は右端）。
 * D-239（利用者の指示）：自分のリストはボタンが多くカードがほとんど隠れるので、編集・複製は左スワイプの「その他」の
 * メニューにまとめる。参加しているリストは編集がないので、今までどおり全部並べる。
 * リストの削除は元に戻せないので、どこから消すときも確認する（D-26）。
 * 共同編集で参加しているリスト（所有者でない）は、編集・削除の代わりに「このリストから抜ける」を出す（D-119）。
 * 左スワイプでも右端に「抜ける」を置き、長く引いて離したときは抜ける確認を出す（D-190）。
 */
export function OwnListCard({
  list,
  swipeOpen,
  onSwipeOpenChange,
  onRemoved,
  onDuplicated,
  onPinChange,
  onHide,
  combineChoices,
  combinedLimitReached,
  sortable,
  showCreatedDate,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuScope, setMenuScope] = useState<MenuScope>("all");
  const menuContainer = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuContainer, menuOpen, closeMenu);
  useInputModality();
  // 削除の確認。「…」から開いたときは「キャンセル」で「…」へ戻す（SC-07-4 の確認と同じ、D-73）
  const [confirming, setConfirming] = useState<"menu" | "swipe" | null>(null);
  // D-119：参加しているリストから抜ける確認
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  // D-190：複製・まとめ表示・抜けるのダイアログを「…」から開いたか。「キャンセル」で「…」へ戻すのは「…」から開いたときだけ
  // （左スワイプから開いたときは戻さない。指の端末では「…」を出さないため）
  const [dialogFromMenu, setDialogFromMenu] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  // D-124：このリストを選んだ状態で、まとめ表示を作るダイアログを出しているか
  const [combining, setCombining] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listBadges = {
    category: list.category.name,
    isPublic: list.is_public,
    hasShareLink: list.has_share_link,
    isCollaborating: !list.is_owner || list.member_count > 0,
    isInviting: list.is_inviting,
  };
  // 「…」を開き直したときにカーソルを移す項目。描画に使わないので ref に置く
  const focusAfterReopen = useRef<MenuItemKey | null>(null);
  const focusAfterDuplicate = useRef(false);
  // 「…」を開いている間・確認や複製のダイアログを出している間は、並べ替えも横に引くこともしない
  const busy =
    menuOpen || confirming !== null || duplicating || combining || sending;
  // D-170：カードそのものを持ち手にする（SC-07 の項目の行と同じ）。キーボードはカードにカーソルがあるときだけ持ち上げ、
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
    id: list.id,
    disabled: !sortable || busy,
    attributes: {
      role: "listitem",
      roleDescription: "並べ替えできるリスト",
    },
  });
  const setCardRef = useCallback(
    (node: HTMLLIElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );
  // D-190（利用者の指示）：指の端末で左スワイプの右端に並べるボタン。「…」と同じ操作で、右端は削除（メンバーは抜ける）
  // D-218：ピン留めは左端に置く（右端は削除・抜ける）
  const swipeActions: SwipeAction[] = [
    list.is_pinned
      ? {
          key: "unpin",
          label: "外す",
          ariaLabel: `${list.title}のピン留めを外す`,
          icon: "pin-off",
          tone: "muted",
          onSelect: () => onPinChange(false),
        }
      : {
          key: "pin",
          label: "ピン留め",
          ariaLabel: `${list.title}をピン留め`,
          icon: "pin",
          tone: "muted",
          onSelect: () => onPinChange(true),
        },
    // D-238：ピン留めの次に置く。隣のボタンと地の色が違うよう、次が「まとめ」「その他」（所有者）か「複製」（メンバー）かで変える
    {
      key: "hide",
      label: "非表示",
      ariaLabel: `${list.title}を一覧から非表示`,
      icon: "eye-off",
      tone: list.is_owner ? "brand" : "deep",
      onSelect: onHide,
    },
    // D-239（利用者の指示）：所有者は「ピン留め・非表示・まとめ・その他・削除」。編集・複製は「その他」のメニューに入れる
    ...(list.is_owner
      ? []
      : [
          {
            key: "duplicate",
            label: "複製",
            ariaLabel: `${list.title}を複製`,
            icon: "copy" as const,
            tone: "brand" as const,
            onSelect: () => openDuplicate(false),
          },
        ]),
    ...(combineChoices
      ? [
          {
            key: "combine",
            label: "まとめ",
            ariaLabel: `${list.title}でまとめ表示を作る`,
            icon: "combined" as const,
            tone: list.is_owner ? ("deep" as const) : ("muted" as const),
            onSelect: () => openCombine(false),
          },
        ]
      : []),
    ...(list.is_owner
      ? [
          {
            key: "more",
            label: "その他",
            ariaLabel: `${list.title}のその他の操作`,
            icon: "more" as const,
            tone: combineChoices ? ("muted" as const) : ("deep" as const),
            onSelect: () => openMenu("more"),
          },
        ]
      : []),
    list.is_owner
      ? {
          key: "delete",
          label: "削除",
          ariaLabel: `${list.title}を削除`,
          icon: "trash",
          tone: "danger",
          onSelect: () => openConfirm("swipe"),
        }
      : {
          key: "leave",
          label: "抜ける",
          ariaLabel: `${list.title}から抜ける`,
          icon: "leave",
          tone: "danger",
          onSelect: () => openLeave(false),
        },
  ];
  const swipeContainer = useRef<HTMLDivElement>(null);
  // D-238：カードの幅。左スワイプのボタンが入らないときに狭めるため、幅が変わるたびに測る
  const [rowWidth, setRowWidth] = useState<number | null>(null);
  useEffect(() => {
    const row = swipeContainer.current;
    if (!row) return;
    const observer = new ResizeObserver(([entry]) =>
      setRowWidth(entry.contentRect.width),
    );
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  const swipeActionWidth = fittedSwipeActionWidth(
    swipeActions.length,
    rowWidth,
  );
  // D-222：指の長押しで出す中身のプレビュー。preview は、出している間の中身の読み込み（D-226）
  const {
    preview,
    closePreview,
    startHold,
    trackHold,
    releaseHold,
    preventTouchMenu,
  } = useLongPressPreview({
    container: swipeContainer,
    load: () => loadListPreview(list.id),
    sortable,
  });
  const swipe = useSwipeToDelete({
    container: swipeContainer,
    // D-222：プレビューを出している間は横に引かない
    disabled: busy || preview !== null,
    actionsWidth: swipeActions.length * swipeActionWidth,
    // D-170：自分で並べた順では、SC-07 と同じく0.3秒押してから（D-179）動かすと並べ替えにする。
    // ほかの並び順では並べ替えがないので、押してから少し間をおいて引いても横に動かす（D-120）
    dragOnHold: sortable,
    open: swipeOpen,
    onOpenChange: onSwipeOpenChange,
    // 長く引いて離したときも、消す（抜ける）前に確認する（グループの見出しと同じ、D-105）
    onLongPull: () => swipeActions.at(-1)?.onSelect?.(),
  });

  // 子の確認・複製のダイアログが閉じてから項目へカーソルを移す（ListMenu と同じ）。
  // D-239：左スワイプの「その他」から開いたときも、押したボタンが閉じて消えるので、メニューへ移す。
  // D-189：キーボードのときだけ項目へ移し、指・マウスではメニューそのものに置く（D-239 で指の端末でも開くため。
  // Safari ではコードで項目へ移すと、指で押しただけでも四角い枠が出る）
  useEffect(() => {
    if (!menuOpen) return;
    const item =
      focusAfterReopen.current ?? (menuScope === "more" ? "edit" : null);
    if (!item) return;
    focusAfterReopen.current = null;
    const menu = menuRef.current;
    focusReopenedMenu(
      menu,
      menu?.querySelector<HTMLElement>(`[data-menu-item="${item}"]`),
    );
  }, [menuOpen, menuScope]);

  // 複製できてダイアログを閉じた後は、「…」のボタンへカーソルを戻す（開いた元の操作へ戻れるように）。
  // ダイアログを開いている間は後ろの画面を操作できないので、閉じてから移す。指・マウスでは移さない（D-189）
  useEffect(() => {
    if (duplicating || !focusAfterDuplicate.current) return;
    focusAfterDuplicate.current = false;
    focusMenuButton(menuContainer.current?.querySelector("button"));
  }, [duplicating]);

  // 「…」から開いたダイアログを閉じたときだけ開き直す（「その他」からは開き直さない、D-239）
  function reopenMenu(item: MenuItemKey) {
    focusAfterReopen.current = item;
    setMenuOpen(true);
  }

  // D-239：左スワイプの「その他」から開く（カーソルは上の effect でメニューへ移す）
  function openMenu(scope: MenuScope) {
    setMenuScope(scope);
    setMenuOpen(true);
  }

  // D-218：「…」から選んだら、メニューを閉じて「…」のボタンへカーソルを戻す（カードは先頭・元の位置へ動く）
  function pinFromMenu(pinned: boolean) {
    setMenuOpen(false);
    menuContainer.current?.querySelector("button")?.focus();
    onPinChange(pinned);
  }

  // D-238：「…」から選んだら、メニューを閉じる。カードは一覧の下へ移るので、カーソルは親が次のカードへ移す
  function hideFromMenu() {
    setMenuOpen(false);
    onHide();
  }

  function openConfirm(from: "menu" | "swipe") {
    setMenuOpen(false);
    setError(null);
    setConfirming(from);
  }

  function openDuplicate(fromMenu: boolean) {
    setDialogFromMenu(fromMenu);
    setMenuOpen(false);
    setDuplicating(true);
  }

  function openCombine(fromMenu: boolean) {
    setDialogFromMenu(fromMenu);
    setMenuOpen(false);
    setCombining(true);
  }

  function openLeave(fromMenu: boolean) {
    setDialogFromMenu(fromMenu);
    setMenuOpen(false);
    setError(null);
    setConfirmingLeave(true);
  }

  // SC-05-6：API-09 で削除する。一覧から外れるとこのカードと確認も消えるので、送信中のまま親へ渡す（二重に送らない）
  async function handleDelete() {
    setSending(true);
    setError(null);
    try {
      await clientApi<void>(`/lists/${list.id}`, { method: "DELETE" });
      onRemoved("deleted");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // 共通9：ほかの画面で先に削除されていたら、一覧から外して読み直す（D-43）
      if (failure instanceof ApiError && failure.status === 404) {
        onRemoved("gone");
        return;
      }
      setError(NETWORK_ERROR_MESSAGE);
      setSending(false);
    }
  }

  // D-119：API-60 でメンバーから抜ける。足した持ち物はリストに残る
  async function handleLeave() {
    setSending(true);
    setError(null);
    try {
      await clientApi<void>(`/lists/${list.id}/membership`, {
        method: "DELETE",
      });
      onRemoved("left");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // すでに外されていた・リストが削除されていたら、一覧から外して読み直す（D-43）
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
      // D-238：非表示にしたカードにカーソルがあったかを、親が見分ける
      data-list-card={list.id}
      // 並べ替えられるときだけ、カードにカーソルを置けるようにし、持ち上げる操作を受ける
      {...(sortable ? { ...attributes, ...listeners } : {})}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      // D-170：動かしている間は、ほかのカードより手前に出して影を付ける。
      // iPhone のリンクのプレビューと文字の選択は、並び順にかかわらず出さない。手動の並べ替えの長押しと、
      // 押してから少し間をおいて引く左スワイプ（D-120）の邪魔になるため（利用者の報告）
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
          actionWidth={swipeActionWidth}
          // 確認・ダイアログを出す前に閉じる。「キャンセル」を押したときに、開いたまま残さない
          onClose={() => onSwipeOpenChange(false)}
        />
        {/* カードだけを横にずらし、下の赤い「削除」を見せる */}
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
          // D-222：指の長押しは中身のプレビューに使うので、端末のメニュー（Android のリンクのメニュー）は出さない
          onContextMenu={preventTouchMenu}
          style={
            swipe.offset < 0
              ? { transform: `translateX(${swipe.offset}px)` }
              : undefined
          }
          // D-151：押している間はカード全体の地を濃くする。スワイプで動かしている間は付けない
          className={`relative card hover:border-line-strong ${swipe.swiping || isDragging ? "" : "press-card"}`}
        >
          {/* D-73：更新日をカードの右下に置くため、リンクを右端まで広げ、「…」は右上に重ねる。
              「…」の下に入る名前と説明文は右を空け、今までと同じ幅で折り返す。
              D-148：行き先に骨組み（loading.tsx）があるので、先読みは骨組みまでで、ページの読み込み（Laravel への送信・
              ログインの期限の延長、D-36）は押してから行う。押した瞬間に骨組み（一度開いた画面なら前の内容）を出し、
              骨組みの見出しには押したリストの名前と、カードに出ていた印を出す */}
          <AppLink
            href={`/lists/${list.id}`}
            onClick={() =>
              rememberOpeningTitle(`/lists/${list.id}`, {
                title: list.title,
                listBadges,
              })
            }
            data-list-link
            data-card-link
            className={`flex flex-col gap-1 px-4 py-3 ${CARD_RADIUS} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
          >
            {/* 右上の「…」の分を右に空ける。D-190：指の端末では「…」を出さないので空けない */}
            <span className="flex items-start gap-3 pr-8 pointer-coarse:pr-0">
              <span className="min-w-0 flex-1 font-medium wrap-break-word">
                {/* D-218：ピン留めしたリストは、名前の前にピンの印を出す */}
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
              </span>
              <UncheckedItemsCount count={list.unchecked_items_count} />
            </span>
            {list.description && (
              <span className="truncate pr-8 text-sm text-muted pointer-coarse:pr-0">
                {list.description}
              </span>
            )}
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              {/* 利用者の指示で、全体の件数は出さない（D-63）。未チェックの数はリスト名の右（D-187） */}
              <ListBadges {...listBadges} />
              {/* D-73：印と同じ行に入らないときは、次の行の右端に回る */}
              <span className="ml-auto">
                {showCreatedDate
                  ? `作成 ${formatDate(list.created_at)}`
                  : `更新 ${formatDate(list.updated_at)}`}
              </span>
            </span>
          </AppLink>

          {/* SC-05-6（D-120）：持ち物の行と同じく、カードの右上に「…」を置く。
              D-190（利用者の指示）：指の端末では見せず（操作は左スワイプ）、読み上げでは今までどおり押せるよう残す */}
          <div ref={menuContainer} className="absolute top-0 right-0 p-0.5">
            <button
              type="button"
              aria-label={`${list.title}の操作`}
              aria-expanded={menuOpen}
              aria-controls={menuId}
              disabled={sending}
              onClick={() => {
                setMenuScope("all");
                setMenuOpen((open) => !open);
              }}
              // 指で押しやすいよう、押せる範囲を44px四方以上にする（D-73）
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 pointer-coarse:sr-only pointer-coarse:min-h-0 pointer-coarse:min-w-0"
            >
              …
            </button>
            {menuOpen && (
              // 下のカードより手前に重ねる。開き直したときは、指・マウスならメニューそのものにカーソルを置く（D-189）
              <div
                ref={menuRef}
                id={menuId}
                tabIndex={-1}
                className="absolute right-0 z-30 mt-1 flex w-64 flex-col menu py-1 outline-none"
              >
                {/* SC-07-4 と同じ形。編集・複製｜削除の2つに分け、削除は赤で示す。
                    リストを増やす・消す操作は、リストの中（SC-07）ではなくここで行う（D-120）。
                    D-239：左スワイプの「その他」から開いたときは、スワイプに並べていない編集・複製だけを出す */}
                <MenuSection>
                  {/* D-218：自分の一覧でだけ先頭に並べる（共同編集のほかのメンバーの一覧は変えない） */}
                  {menuScope === "all" && (
                    <>
                      <li>
                        <button
                          type="button"
                          data-menu-item="pin"
                          onClick={() => pinFromMenu(!list.is_pinned)}
                          className={MENU_ITEM}
                        >
                          {list.is_pinned ? (
                            <MenuLabel icon="pin-off">ピン留めを外す</MenuLabel>
                          ) : (
                            <MenuLabel icon="pin">ピン留め</MenuLabel>
                          )}
                        </button>
                      </li>
                      {/* D-238：自分の一覧でだけ隠す（共同編集のほかのメンバーの一覧は変えない）。戻すのは一覧の下の「非表示のリスト」から */}
                      <li>
                        <button
                          type="button"
                          data-menu-item="hide"
                          onClick={hideFromMenu}
                          className={MENU_ITEM}
                        >
                          <MenuLabel icon="eye-off">一覧から非表示</MenuLabel>
                        </button>
                      </li>
                    </>
                  )}
                  {/* D-119：リストそのものの編集は所有者だけ */}
                  {list.is_owner && (
                    <li>
                      <AppLink
                        href={editHrefFromIndex(list.id)}
                        prefetch={false}
                        data-menu-item="edit"
                        className={MENU_ITEM}
                      >
                        <MenuLabel icon="edit">リストを編集</MenuLabel>
                      </AppLink>
                    </li>
                  )}
                  <li>
                    {/* D-239（利用者の指示）：「その他」から開いた複製は、左スワイプから開いたときと同じく
                        「キャンセル」で「その他」を開き直さず一覧に戻す */}
                    <button
                      type="button"
                      data-menu-item="duplicate"
                      onClick={() => openDuplicate(menuScope === "all")}
                      className={MENU_ITEM}
                    >
                      <MenuLabel icon="copy">このリストを複製</MenuLabel>
                    </button>
                  </li>
                  {/* D-124：このリストとほかのリストを、まとめ表示で1つの画面に並べる。
                      見られるリストが2件以上のときだけ出し、まとめ表示を使わない人の「…」は今までどおりにする */}
                  {menuScope === "all" && combineChoices && (
                    <li>
                      <button
                        type="button"
                        data-menu-item="combine"
                        onClick={() => openCombine(true)}
                        className={MENU_ITEM}
                      >
                        <MenuLabel icon="combined">まとめ表示を作る</MenuLabel>
                      </button>
                    </li>
                  )}
                </MenuSection>
                {menuScope === "all" && (
                  <MenuSection divided>
                    {list.is_owner ? (
                      <li>
                        <button
                          type="button"
                          data-menu-item="delete"
                          onClick={() => openConfirm("menu")}
                          className={`${MENU_ITEM} text-danger`}
                        >
                          <MenuLabel icon="trash" danger>
                            このリストを削除
                          </MenuLabel>
                        </button>
                      </li>
                    ) : (
                      // D-119：メンバーはリストを消せないので、自分が抜ける操作を同じ場所に置く
                      <li>
                        <button
                          type="button"
                          data-menu-item="leave"
                          onClick={() => openLeave(true)}
                          className={`${MENU_ITEM} text-danger`}
                        >
                          <MenuLabel icon="leave" danger>
                            このリストから抜ける
                          </MenuLabel>
                        </button>
                      </li>
                    )}
                  </MenuSection>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SC-05-7・D-26・D-119：元のリストを削除する影響は、公開リストの案内と分けて伝える。 */}
      <ConfirmDialog
        open={confirming !== null}
        title="リストを削除しますか？"
        message={[
          `「${list.title}」を削除します。`,
          "リスト内の項目もすべて削除されます。",
          ...(list.member_count > 0
            ? ["共同編集のメンバーも使えなくなります。"]
            : []),
        ]}
        caution={
          list.is_public
            ? "※ 公開リストは残ります。「自分の公開リスト」から削除できます。"
            : undefined
        }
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

      {/* D-119：抜けた後に戻るには新しい招待が要るので、確認してから抜ける */}
      <ConfirmDialog
        open={confirmingLeave}
        title="リストから抜ける"
        message={[
          `「${list.title}」から抜けますか？`,
          "あなたが追加した項目はリストに残ります。",
          // D-236（利用者が選んだ）：自分だけのグループは、ほかのメンバーには見えないので中の項目ごと削除する
          "自分だけのグループは削除されます。",
        ]}
        caution="※ もう一度参加するには、招待リンクが必要です。"
        confirmLabel="リストから抜ける"
        cancelLabel="キャンセル"
        busy={sending}
        destructive
        error={error}
        onConfirm={() => void handleLeave()}
        onCancel={() => {
          setConfirmingLeave(false);
          if (dialogFromMenu) reopenMenu("leave");
        }}
      />

      {/* SC-05-6：複製した後は一覧に残る（D-120）。
          運営が非公開にしたリストは、送ったときにダイアログの中で理由を出す（D-116） */}
      {duplicating && (
        <DuplicateListDialog
          listId={list.id}
          title={list.title}
          onCancel={() => {
            setDuplicating(false);
            if (dialogFromMenu) reopenMenu("duplicate");
          }}
          onDuplicated={() => {
            // 左スワイプから開いたときは「…」を見せていないので戻さない（D-190）
            focusAfterDuplicate.current = dialogFromMenu;
            setDuplicating(false);
            onDuplicated();
          }}
        />
      )}

      {/* SC-05-14・D-222：指の長押しで出す中身のプレビュー */}
      {preview && (
        <ListPreviewDialog
          listId={list.id}
          load={preview}
          title={list.title}
          listBadges={listBadges}
          onClose={closePreview}
        />
      )}

      {/* SC-05-9・D-124：押したリストを選んだ状態で始める。作ったらそのまとめ表示（SC-20）を開く */}
      {combining && combineChoices && (
        <CombinedViewDialog
          view={null}
          initialListIds={[list.id]}
          lists={combineChoices}
          limitReached={combinedLimitReached}
          onCancel={() => {
            setCombining(false);
            if (dialogFromMenu) reopenMenu("combine");
          }}
          onSaved={(saved) => router.push(combinedViewPath(saved.id))}
        />
      )}
    </li>
  );
}
