"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AppLink } from "@/components/AppLink";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TOUCH_TOLERANCE_PX } from "@/components/dragSensors";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { CombinedViewDialog } from "@/features/combined-views/CombinedViewDialog";
import { combinedViewPath } from "@/features/combined-views/returnPath";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { formatDate } from "@/lib/format";
import type { PackingListDetail, PackingListSummary } from "@/types/api";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import { DuplicateListDialog } from "./DuplicateListDialog";
import { editHrefFromIndex } from "./editReturn";
import { ListBadges } from "./ListBadges";
import { ListPreviewDialog } from "./ListPreviewDialog";
import { loadListPreview } from "./listPreviewLoad";
import { MENU_ITEM, MenuLabel, MenuSection } from "./ListMenu";
import { SwipeDeleteLayer, type SwipeAction } from "./SwipeDeleteLayer";
import { SWIPE_ACTION_WIDTH, useSwipeToDelete } from "./useSwipeToDelete";

// 確認・複製のダイアログで「キャンセル」を押した後に、カーソルを戻す「…」の項目
type MenuItemKey = "duplicate" | "combine" | "delete" | "leave";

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

// D-222（利用者が案から選んだ）：指で押したまま動かさずにこれだけたつと、中身のプレビューを出す。
// 手動で並べ替えでは0.3秒（D-179）で持ち上がるので、その後に指を動かせば今までどおり並べ替えになる。
// D-226（利用者の指示）：0.5秒では早いので遅くした
const PREVIEW_HOLD_MS = 700;
// D-226：押したまま動かさずにこれだけたったら、中身を読み始める（指の長押しの0.3秒、D-179）。
// スクロール・押すだけでは読まず、プレビューを出すまでに届くようにする
const PREVIEW_LOAD_MS = 300;
// プレビューを出した後に、指をこれだけ動かしたら閉じて並べ替えを続ける（手動で並べ替えのとき。iPhone のホーム画面と同じ）
const PREVIEW_MOVE_PX = 10;
// 指を離した後に届くクリックを、プレビューの外・中を押した操作として受け取らない時間
const RELEASE_CLICK_MS = 400;

// 長押しで開く指の動き。opened は、プレビューを出したか（出した後の動きは左スワイプに渡さない）
type HoldGesture = {
  pointerId: number;
  x: number;
  y: number;
  timer: number;
  // D-226：中身を読み始める時計と、読み始めた読み込み
  loadTimer: number;
  load: Promise<PackingListDetail> | null;
  opened: boolean;
};

/**
 * D-222：プレビューを出したときに指はまだ画面に触れているので、離したときのクリックが
 * プレビューの外（閉じる）や中（リストを開く）に当たらないよう、離して少したつまで止める
 */
function blockClicksUntilRelease() {
  const stop = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, { capture: true });
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    window.removeEventListener("click", stop, { capture: true });
  };
  const release = () => {
    window.removeEventListener("pointerup", release, { capture: true });
    window.removeEventListener("pointercancel", release, { capture: true });
    window.setTimeout(remove, RELEASE_CLICK_MS);
  };
  window.addEventListener("pointerup", release, { capture: true });
  window.addEventListener("pointercancel", release, { capture: true });
  // 離したことが届かなかったときも、いつまでもクリックを止めたままにしない
  window.setTimeout(remove, 10_000);
}

/**
 * SC-05-4・6 自分のリストのカード（D-120）。押すとリストの内容（SC-07）へ移り、右上の「…」から
 * 編集・複製・削除ができる。スマホでは左にスワイプしても削除できる（持ち物の行と同じ、D-105）。
 * D-190（利用者の指示）：指の端末では「…」を出さず、「…」の操作を全部、左スワイプのボタンに並べる（削除は右端）。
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
  combineChoices,
  combinedLimitReached,
  sortable,
  showCreatedDate,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainer = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(menuContainer, menuOpen, closeMenu);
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
  // D-222：指の長押しで出す中身のプレビュー。出している間は、その中身の読み込み（D-226）
  const [previewLoad, setPreviewLoad] =
    useState<Promise<PackingListDetail> | null>(null);
  const hold = useRef<HoldGesture | null>(null);
  // 最後にカードを押したのが指か。指の長押しで出る端末のメニュー（Android のリンクのメニュー）を止めるのに使う
  const lastPointerTouch = useRef(false);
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
    ...(list.is_owner
      ? [
          {
            key: "edit",
            label: "編集",
            ariaLabel: `${list.title}を編集`,
            icon: "edit" as const,
            tone: "deep" as const,
            href: editHrefFromIndex(list.id),
          },
        ]
      : []),
    {
      key: "duplicate",
      label: "複製",
      ariaLabel: `${list.title}を複製`,
      icon: "copy",
      tone: "brand",
      onSelect: () => openDuplicate(false),
    },
    ...(combineChoices
      ? [
          {
            key: "combine",
            label: "まとめ",
            ariaLabel: `${list.title}でまとめ表示を作る`,
            icon: "combined" as const,
            tone: "muted" as const,
            onSelect: () => openCombine(false),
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
  const swipe = useSwipeToDelete({
    container: swipeContainer,
    // D-222：プレビューを出している間は横に引かない
    disabled: busy || previewLoad !== null,
    actionsWidth: swipeActions.length * SWIPE_ACTION_WIDTH,
    // D-170：自分で並べた順では、SC-07 と同じく0.3秒押してから（D-179）動かすと並べ替えにする。
    // ほかの並び順では並べ替えがないので、押してから少し間をおいて引いても横に動かす（D-120）
    dragOnHold: sortable,
    open: swipeOpen,
    onOpenChange: onSwipeOpenChange,
    // 長く引いて離したときも、消す（抜ける）前に確認する（グループの見出しと同じ、D-105）
    onLongPull: () => swipeActions.at(-1)?.onSelect?.(),
  });

  // D-222：プレビューを出した後の指の動きで、後ろの一覧をスクロールしない
  // （手動で並べ替えでカードを動かしている間は、dnd-kit が止めている）
  useEffect(() => {
    const element = swipeContainer.current;
    if (!element) return;
    function handleTouchMove(event: TouchEvent) {
      if (hold.current?.opened && event.cancelable) event.preventDefault();
    }
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    return () => element.removeEventListener("touchmove", handleTouchMove);
  }, []);

  // 長押しの途中ならやめる。出したプレビューはそのまま残す
  function releaseHold() {
    const current = hold.current;
    if (current && !current.opened) {
      window.clearTimeout(current.timer);
      window.clearTimeout(current.loadTimer);
    }
    hold.current = null;
  }

  // D-222：指で押したら、動かさずに PREVIEW_HOLD_MS たったときにプレビューを出す。
  // 左に引いたボタンを出している・「…」やダイアログを出している間は出さない
  function startHold(event: ReactPointerEvent<HTMLDivElement>) {
    lastPointerTouch.current = event.pointerType === "touch";
    releaseHold();
    if (event.pointerType !== "touch" || busy || swipe.offset !== 0) return;
    const gesture: HoldGesture = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: 0,
      loadTimer: 0,
      load: null,
      opened: false,
    };
    gesture.loadTimer = window.setTimeout(() => {
      if (hold.current === gesture) gesture.load = loadListPreview(list.id);
    }, PREVIEW_LOAD_MS);
    gesture.timer = window.setTimeout(() => {
      if (hold.current !== gesture) return;
      gesture.opened = true;
      blockClicksUntilRelease();
      setPreviewLoad(gesture.load ?? loadListPreview(list.id));
    }, PREVIEW_HOLD_MS);
    hold.current = gesture;
  }

  // 指の動きを見て、長押しをやめる・出したプレビューを閉じる。true のときは左スワイプに渡さない
  function trackHold(event: ReactPointerEvent<HTMLDivElement>): boolean {
    const current = hold.current;
    if (!current || current.pointerId !== event.pointerId) return false;
    const distance = Math.hypot(
      event.clientX - current.x,
      event.clientY - current.y,
    );
    if (!current.opened) {
      // 動かしたら長押しではない（スクロール・左スワイプ・並べ替え）
      if (distance > TOUCH_TOLERANCE_PX) releaseHold();
      return false;
    }
    // 手動で並べ替えでは、出した後に指を動かしたら閉じて、持ち上げたカードをそのまま動かす
    if (sortable && distance > PREVIEW_MOVE_PX) setPreviewLoad(null);
    return true;
  }

  // 子の確認・複製のダイアログが閉じてから項目へカーソルを移す（ListMenu と同じ）
  useEffect(() => {
    const item = focusAfterReopen.current;
    if (!menuOpen || !item) return;
    focusAfterReopen.current = null;
    menuContainer.current
      ?.querySelector<HTMLElement>(`[data-menu-item="${item}"]`)
      ?.focus();
  }, [menuOpen]);

  // 複製できてダイアログを閉じた後は、「…」のボタンへカーソルを戻す（開いた元の操作へ戻れるように）。
  // ダイアログを開いている間は後ろの画面を操作できないので、閉じてから移す
  useEffect(() => {
    if (duplicating || !focusAfterDuplicate.current) return;
    focusAfterDuplicate.current = false;
    menuContainer.current?.querySelector("button")?.focus();
  }, [duplicating]);

  function reopenMenu(item: MenuItemKey) {
    focusAfterReopen.current = item;
    setMenuOpen(true);
  }

  // D-218：「…」から選んだら、メニューを閉じて「…」のボタンへカーソルを戻す（カードは先頭・元の位置へ動く）
  function pinFromMenu(pinned: boolean) {
    setMenuOpen(false);
    menuContainer.current?.querySelector("button")?.focus();
    onPinChange(pinned);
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
          // 確認・ダイアログを出す前に閉じる。「キャンセル」を押したときに、開いたまま残さない
          onClose={() => onSwipeOpenChange(false)}
        />
        {/* カードだけを横にずらし、下の赤い「削除」を見せる */}
        <div
          {...swipe.handlers}
          onPointerDown={(event) => {
            startHold(event);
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
          onContextMenu={(event) => {
            if (lastPointerTouch.current) event.preventDefault();
          }}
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
            {/* D-187：リスト名の右（「…」の左）に未チェックの数を「3件」の形で出す（数字だけの形から、利用者の指示で「件」を付けた）。
                項目がないリスト・全部チェック済みのリストには出さない。「件」だけでは何の数か読み上げで分からないので、言葉は読み上げとマウスで出す */}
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
              {list.unchecked_items_count > 0 && (
                <span
                  title={`未チェック ${list.unchecked_items_count}件`}
                  className="shrink-0 whitespace-nowrap text-muted tabular-nums"
                >
                  <span aria-hidden="true">{`${list.unchecked_items_count}件`}</span>
                  <span className="sr-only">
                    {`未チェック ${list.unchecked_items_count}件`}
                  </span>
                </span>
              )}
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
              onClick={() => setMenuOpen((open) => !open)}
              // 指で押しやすいよう、押せる範囲を44px四方以上にする（D-73）
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted press hover:bg-sunken disabled:opacity-50 pointer-coarse:sr-only pointer-coarse:min-h-0 pointer-coarse:min-w-0"
            >
              …
            </button>
            {menuOpen && (
              // 下のカードより手前に重ねる
              <div
                id={menuId}
                className="absolute right-0 z-30 mt-1 flex w-64 flex-col menu py-1"
              >
                {/* SC-07-4 と同じ形。編集・複製｜削除の2つに分け、削除は赤で示す。
                    リストを増やす・消す操作は、リストの中（SC-07）ではなくここで行う（D-120） */}
                <MenuSection>
                  {/* D-218：自分の一覧でだけ先頭に並べる（共同編集のほかのメンバーの一覧は変えない） */}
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
                  {/* D-119：リストそのものの編集は所有者だけ */}
                  {list.is_owner && (
                    <li>
                      <AppLink
                        href={editHrefFromIndex(list.id)}
                        prefetch={false}
                        className={MENU_ITEM}
                      >
                        <MenuLabel icon="edit">リストを編集</MenuLabel>
                      </AppLink>
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      data-menu-item="duplicate"
                      onClick={() => openDuplicate(true)}
                      className={MENU_ITEM}
                    >
                      <MenuLabel icon="copy">このリストを複製</MenuLabel>
                    </button>
                  </li>
                  {/* D-124：このリストとほかのリストを、まとめ表示で1つの画面に並べる。
                      見られるリストが2件以上のときだけ出し、まとめ表示を使わない人の「…」は今までどおりにする */}
                  {combineChoices && (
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
      {previewLoad && (
        <ListPreviewDialog
          listId={list.id}
          load={previewLoad}
          title={list.title}
          listBadges={listBadges}
          onClose={() => setPreviewLoad(null)}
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
