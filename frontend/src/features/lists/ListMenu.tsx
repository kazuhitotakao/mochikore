"use client";

import { AppLink } from "@/components/AppLink";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon, type IconName } from "@/components/Icon";
import { TextSizeMenuRow } from "@/components/TextSizeMenuRow";
import {
  focusMenuButton,
  focusReopenedMenu,
  useInputModality,
} from "@/components/menuFocus";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { InviteLink, ItemDeleteResult } from "@/types/api";
import { CollaborativeBadge, InvitingBadge } from "./CollaborativeBadge";
import { CollaborationDialog } from "./CollaborationDialog";
import { bulkDeleteErrorMessage } from "./itemErrors";
import { waitForItemSaves } from "./itemSaveQueue";
import { tokyoDateLabel } from "./lastChecked";
import { ShareLinkDialog } from "./ShareLinkDialog";
import { TextExportDialog } from "./TextExportDialog";
import type { TextSource } from "./listText";
import { listPagePath } from "@/features/combined-views/returnPath";
import type { PublishList } from "./usePublishList";
import { PublicBadge } from "./PublicBadge";
import { publicListDetailFromListHref } from "./publicSearch";
import { PublishConfirmDialog } from "./PublishConfirmDialog";

type Props = {
  listId: number;
  // D-129：「送る」でリンクと一緒に送る文に入れる。共同編集で変わったときも今の名前にする
  listTitle: string;
  // D-94：チェック済みを表示しているか。SC-06・SC-09 へ移るときに表示を引き継ぐのに使う
  showChecked: boolean;

  onChecksReset: () => void;
  // 非表示・たたんだグループの中も含む、チェック済みの持ち物（SC-07、利用者の指示）
  checkedItemIds: number[];
  onCheckedItemsDeleted: (itemIds: number[], result: ItemDeleteResult) => void;
  // D-142：「項目を全部削除」で消すもの。隠れたチェック済み・たたんだグループの中も含む全部の持ち物とグループ
  allItemIds: number[];
  allGroupIds: number[];
  // D-250：非表示の項目・グループの数。全部削除では消さずに残すので、あるときだけ確認に添える
  hiddenCount?: number;
  onAllDeleted: (
    itemIds: number[],
    groupIds: number[],
    result: ItemDeleteResult,
  ) => void;
  // SC-07-16：並べ替えなどの自動保存が終わるまでは、整理画面へ移らない
  saving: boolean;
  // SC-07-18・D-100：「選んで削除」で、この画面のまま選ぶ表示にする。選ぶものがなければ押せない
  canSelectToDelete: boolean;
  onSelectToDelete: () => void;
  // SC-07-21・D-118：「別のリストへコピー・移動」で同じ選ぶ表示にする。持ち物がなければ押せない
  canSelectToTransfer: boolean;
  onSelectToTransfer: () => void;
  // D-196：公開ページは元のリストとは別のIDを使う。
  publicListId: number | null;
  publicUpdatedAt: string | null;
  publishDisabled: boolean;
  // 運営による非公開の案内の id。押せない理由として読み上げる
  publishDescribedBy?: string;
  publication: PublishList;
  // SC-07-4・F-29：限定公開のリンク（なければ null）。運営が非公開にしたリストでは作れない（D-114）
  shareToken: string | null;
  onShareTokenChange: (token: string | null) => void;
  shareDisabled: boolean;
  // D-118：運営が非公開にしたリストの持ち物はコピー・移動できない
  transferDisabled: boolean;
  onModerated: () => void;
  // SC-07-4・F-34：共同編集（D-119）。リストそのものの操作（編集・公開・リンクで共有・招待）は所有者だけ
  isOwner: boolean;
  // 所有者を除く共同編集のメンバーの数
  memberCount: number;
  onMemberCountChange: (count: number) => void;
  // 招待リンク（所有者だけ。なければ null）
  invite: InviteLink | null;
  onInviteChange: (invite: InviteLink | null) => void;
  // D-124：まとめ表示（SC-20）から開いたときの、そのまとめ表示のID（なければ null）
  combinedViewId: number | null;
  // D-160：「テキストでコピー」の中身。開いている間だけ読む（共同編集で変わったときもプレビューを今の内容にする）。
  // 項目が1件もなければ押せない
  getTextSource: () => TextSource;
  canExportText: boolean;
};

type Confirming = "reset-checks" | "delete-checked" | "delete-all" | null;

// 確認で「キャンセル」を押した後・ダイアログを閉じた後や、メニューの中身を切り替えた後に、カーソルを移す「…」の項目
type MenuItemKey =
  | "public"
  | "refresh-public"
  | "reset-checks"
  | "delete-checked"
  | "delete-all"
  | "share-publish"
  | "share-back"
  | "share-link"
  | "collaboration"
  | "text-export";

// D-169：「…」の中身。「共有・公開」を押すと、同じ枠の中身がその詳細に切り替わる
type MenuPage = "main" | "share";

// D-169：「共有・公開」の詳細メニューの中にある項目。確認の「キャンセル」で戻るときは、詳細メニューを開いて戻す
// 「共同編集」は所有者だけ詳細メニューに置くので、ここには入れず reopenMenu で分ける
const SHARE_PAGE_ITEMS: readonly MenuItemKey[] = [
  "public",
  "refresh-public",
  "share-back",
  "share-link",
];

// SC-07-4「…」メニュー
export function ListMenu({
  listId,
  listTitle,
  showChecked,

  onChecksReset,
  checkedItemIds,
  onCheckedItemsDeleted,
  allItemIds,
  allGroupIds,
  hiddenCount = 0,
  onAllDeleted,
  saving,
  canSelectToDelete,
  onSelectToDelete,
  canSelectToTransfer,
  onSelectToTransfer,
  publicListId,
  publicUpdatedAt,
  publishDisabled,
  publishDescribedBy,
  publication,
  shareToken,
  onShareTokenChange,
  shareDisabled,
  transferDisabled,
  onModerated,
  isOwner,
  memberCount,
  onMemberCountChange,
  invite,
  onInviteChange,
  combinedViewId,
  getTextSource,
  canExportText,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const menuId = useId();
  const collaborativeNoteId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<MenuPage>("main");
  const menuContainer = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // D-189：開き直したときのカーソルを、メニューそのものに置けるようにする（focusReopenedMenu）
  const menuPanel = useRef<HTMLDivElement>(null);
  useDismiss(menuContainer, menuOpen, closeMenu);
  useInputModality();
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 確認を開いた後に別の通信が完了しても、確認した対象を勝手に増やさない（D-100、利用者の指示）。
  const [checkedDeleteIds, setCheckedDeleteIds] = useState<number[]>([]);
  // D-142：「項目を全部削除」も、確認を開いたときの持ち物とグループだけを消す
  const [allDeleteTarget, setAllDeleteTarget] = useState<{
    itemIds: number[];
    groupIds: number[];
  }>({ itemIds: [], groupIds: [] });
  // 「…」を開き直したときにカーソルを移す項目。描画に使わないので ref に置く
  const focusAfterReopen = useRef<MenuItemKey | null>(null);
  const focusAfterCheckedDelete = useRef(false);
  // SC-07-4・D-114：「リンクで共有」のダイアログを開いているか
  const [sharing, setSharing] = useState(false);
  // SC-07-4・D-119：「共同編集」のダイアログを開いているか
  const [collaborating, setCollaborating] = useState(false);
  // D-160：「テキストでコピー」のダイアログを開いているか
  const [exporting, setExporting] = useState(false);
  // D-119・D-196：共同編集中の内容を新たに公開・リンクで共有することはできない。
  const collaborative = memberCount > 0 || invite !== null;
  // D-114・D-48：運営が非公開にしたリストのリンクは開けないので、限定公開の状態を表示しない。
  const hasShareLink = shareToken !== null && !shareDisabled;
  const inviteBlockedReason = shareDisabled
    ? "このリストは運営により非公開になっています。"
    : shareToken !== null
      ? "限定公開中のリストは、リンクを止めてから招待してください。"
      : null;

  // 確認（子の ConfirmDialog）が閉じてから項目へカーソルを移す。子の effect が先に動くので、
  // 確認を開いている間（後ろの画面を操作できない間）に移そうとして失敗することはない。
  // D-169：メニューの中身を切り替えたときも、押したボタンが消えるので、切り替えた先の項目へ移す。
  // D-189：項目へ移すのはキーボードで操作していたときだけ。指・マウスではメニューそのものに置き、枠の線を出さない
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
  }, [menuOpen, menuPage]);

  useEffect(() => {
    if (confirming !== null || sending || !focusAfterCheckedDelete.current)
      return;
    focusAfterCheckedDelete.current = false;
    // 子の確認が閉じ、送信中の無効化も外れた後で「…」へ戻す（D-73）。キーボードで操作していたときだけ（D-189）
    focusMenuButton(menuContainer.current?.querySelector("button"));
  }, [confirming, sending]);

  // SC-07-4（利用者の指示）：「…」から開いた確認で「キャンセル」を押したら（Esc・外枠も同じ）、
  // 「…」を開いたまま戻し、続けて別の操作を選べるようにする。押した項目へカーソルを戻す（D-73）
  // D-169：詳細メニュー（「共有・公開」）の項目なら、詳細メニューを開いて戻す。
  // D-189（利用者の指示）：「リンクで共有」「共同編集」「テキストでコピー」のダイアログも、閉じたら同じく開いた元のメニューへ戻す
  function reopenMenu(item: MenuItemKey) {
    focusAfterReopen.current = item;
    setMenuPage(
      SHARE_PAGE_ITEMS.includes(item) || (item === "collaboration" && isOwner)
        ? "share"
        : "main",
    );
    setMenuOpen(true);
  }

  // D-169：メニューの中身を切り替える。押したボタンは消えるので、切り替えた先の対になるボタンへカーソルを移す
  function showMenuPage(page: MenuPage) {
    focusAfterReopen.current =
      page === "share" ? "share-back" : "share-publish";
    setMenuPage(page);
  }

  function openConfirm(kind: Exclude<Confirming, null>) {
    setMenuOpen(false);
    setError(null);
    setConfirming(kind);
  }

  // 401・403 email_not_verified・404 で画面を移動・読み直ししたら true
  function handleMovingError(failure: unknown): boolean {
    if (redirectIfAuthError(failure)) return true;

    // 共通9：ほかの画面で先に削除されていたら、読み直して「ページが見つかりません」にする（D-43）
    if (failure instanceof ApiError && failure.status === 404) {
      router.refresh();
      return true;
    }

    return false;
  }

  // D-94：SC-06 から戻ったときもチェック済みの表示を引き継ぐ。表示の切替は画面の中の状態なので、開くときのURLで渡す
  // D-124：まとめ表示から開いたときは、SC-06 から戻った後も「←」でまとめ表示へ戻れるよう、開いた元も渡す。
  // グループ整理（SC-09）は、「…」の左の「項目を整理」から同じ形で開く（D-184）
  const editHref = listPagePath(`/lists/${listId}/edit`, {
    showChecked,

    combinedViewId,
  });
  // D-136（利用者の指示）：公開ページ（SC-11）の「←」で公開リスト一覧ではなくこのリストへ戻れるよう、戻り先を渡す。
  // チェック済みの表示・開いた元のまとめ表示も、SC-06 と同じく引き継ぐ
  const publicPageHref =
    publicListId === null
      ? null
      : publicListDetailFromListHref(
          publicListId,
          listPagePath(`/lists/${listId}`, {
            showChecked,

            combinedViewId,
          }),
        );

  // SC-07-14・D-17：チェックだけ外し、持ち物は残す（API-13）
  async function handleResetChecks() {
    if (saving) return;
    setSending(true);
    setError(null);

    try {
      await clientApi<void>(`/lists/${listId}/reset-checks`, {
        method: "POST",
      });
      onChecksReset();
      setConfirming(null);
    } catch (failure) {
      if (handleMovingError(failure)) return;
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      setSending(false);
    }
  }

  // チェック済みも「選んで削除」と同じAPI-38で消す。グループは消さず、戻す候補にも入れない（D-100）。
  async function handleDeleteChecked() {
    if (
      sending ||
      saving ||
      publication.sending ||
      checkedDeleteIds.length === 0
    )
      return;
    setSending(true);
    setError(null);

    try {
      await waitForItemSaves(listId);
      const result = await clientApi<ItemDeleteResult>(
        `/lists/${listId}/items/bulk-delete`,
        {
          method: "POST",
          body: {
            item_ids: checkedDeleteIds,
            group_ids: [],
            checked_only: true,
          },
        },
      );
      onCheckedItemsDeleted(checkedDeleteIds, result);
      focusAfterCheckedDelete.current = true;
      setConfirming(null);
    } catch (failure) {
      if (handleMovingError(failure)) return;
      setError(bulkDeleteErrorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  // D-142（利用者の指示）：持ち物とグループを全部消して、空のリストにする。「選んで削除」と同じAPI-38で消し、
  // リスト名・説明文・公開・共同編集はそのまま（公開内容は写しなので変わらない、D-136）
  async function handleDeleteAll() {
    const { itemIds, groupIds } = allDeleteTarget;
    if (
      sending ||
      saving ||
      publication.sending ||
      (itemIds.length === 0 && groupIds.length === 0)
    )
      return;
    setSending(true);
    setError(null);

    try {
      const result = await clientApi<ItemDeleteResult>(
        `/lists/${listId}/items/bulk-delete`,
        { method: "POST", body: { item_ids: itemIds, group_ids: groupIds } },
      );
      onAllDeleted(itemIds, groupIds, result);
      focusAfterCheckedDelete.current = true;
      setConfirming(null);
    } catch (failure) {
      if (handleMovingError(failure)) return;
      setError(bulkDeleteErrorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  // D-142：消すものを件数で伝える。0件の側は書かない
  const allDeleteParts = [
    allDeleteTarget.itemIds.length > 0 &&
      `項目（${allDeleteTarget.itemIds.length}件）`,
    allDeleteTarget.groupIds.length > 0 &&
      `グループ（${allDeleteTarget.groupIds.length}件）`,
  ].filter((part) => typeof part === "string");

  // SC-07-4・D-119：招待した人と同じリストを一緒に編集する。メンバーには顔ぶれだけを見せる。
  // 人数は所有者を入れて数え、「リンクで共有」の「共有中」と同じ位置に出す。
  // 所有者は「共有・公開」の中、メンバーは「…」に直接置く（D-169）
  const collaborationItem = (
    <li>
      <button
        type="button"
        data-menu-item="collaboration"
        onClick={() => {
          setMenuOpen(false);
          setCollaborating(true);
        }}
        className={MENU_ITEM}
      >
        <MenuLabel icon="people">共同編集</MenuLabel>
        {collaborative && (
          <span className="mr-1 ml-auto text-sm text-brand">
            {memberCount > 0 ? `${memberCount + 1}人` : "招待中"}
          </span>
        )}
      </button>
    </li>
  );

  // D-169（利用者の指示）：「共有・公開」の詳細メニュー。「…」と同じ枠の中身を入れ替えて出す（iPhone の設定と同じ形）。
  // いちばん上の「‹ 共有・公開」で元のメニューに戻る。所有者だけ（メンバーは公開・リンクで共有を使えない）
  const sharePage = (
    <>
      <MenuSection>
        <li>
          <button
            type="button"
            aria-label="「共有・公開」から戻る"
            data-menu-item="share-back"
            onClick={() => showMenuPage("main")}
            className={`${MENU_ITEM} font-bold`}
          >
            <Icon name="chevron" className="size-5 rotate-90 text-muted" />
            <span>共有・公開</span>
          </button>
        </li>
      </MenuSection>
      <MenuSection divided>
        {publicPageHref === null ? (
          <li>
            <button
              type="button"
              aria-describedby={
                collaborative ? collaborativeNoteId : publishDescribedBy
              }
              disabled={publishDisabled || collaborative}
              data-menu-item="public"
              onClick={() => {
                setMenuOpen(false);
                publication.requestPublish();
              }}
              className={MENU_ITEM}
            >
              <MenuLabel icon="public">一般公開</MenuLabel>
            </button>
          </li>
        ) : (
          <>
            <li className="px-4 pt-2 text-sm font-bold">一般公開</li>
            <li>
              <button
                type="button"
                aria-describedby={
                  collaborative ? collaborativeNoteId : publishDescribedBy
                }
                disabled={publishDisabled || collaborative}
                data-menu-item="refresh-public"
                onClick={() => {
                  setMenuOpen(false);
                  publication.requestPublish("refresh");
                }}
                className={MENU_ITEM}
              >
                <MenuLabel icon="refresh">公開内容を更新</MenuLabel>
                {publicUpdatedAt && (
                  <time
                    dateTime={publicUpdatedAt}
                    suppressHydrationWarning
                    className="ml-auto shrink-0 text-sm text-muted"
                  >
                    {tokyoDateLabel(new Date(publicUpdatedAt), new Date())}
                    の内容
                  </time>
                )}
              </button>
            </li>
            <li>
              <AppLink
                href={publicPageHref}
                prefetch={false}
                className={MENU_ITEM}
              >
                <MenuLabel icon="view">公開ページを見る</MenuLabel>
              </AppLink>
            </li>
          </>
        )}
      </MenuSection>
      <MenuSection divided>
        {/* SC-07-4・D-114：公開とは別に、リンクを知っている人だけに見せる。非公開のまま・0件でも使える */}
        <li>
          <button
            type="button"
            aria-describedby={
              collaborative
                ? collaborativeNoteId
                : shareDisabled
                  ? publishDescribedBy
                  : undefined
            }
            disabled={shareDisabled || collaborative}
            data-menu-item="share-link"
            onClick={() => {
              setMenuOpen(false);
              setSharing(true);
            }}
            className={MENU_ITEM}
          >
            <MenuLabel icon="link">限定公開</MenuLabel>
            {/* D-114（利用者の指示）：ダイアログを開かなくても共有中か分かるよう、行の右端に出す。
                運営が非公開にしたリストはリンクが開けなくなるので出さない（D-48） */}
            {hasShareLink && (
              <span className="mr-1 ml-auto text-sm text-brand">公開中</span>
            )}
          </button>
        </li>
        {collaborationItem}
        {/* 押せない理由を、メニューの中で文字でも伝える */}
        {collaborative && (
          <li
            id={collaborativeNoteId}
            className="px-4 pt-1 pb-2 text-sm text-muted"
          >
            共同編集中は、一般公開の開始・更新や限定公開を利用できません。
          </li>
        )}
      </MenuSection>
    </>
  );

  return (
    <div ref={menuContainer} className="relative">
      <button
        type="button"
        aria-label="リストの操作"
        // D-134：開いている間に一覧の下の空きを押しても、メニューを閉じるだけにする（AddItemRow）
        data-menu-trigger
        aria-expanded={menuOpen}
        aria-controls={menuId}
        disabled={sending}
        onClick={() => {
          // D-169：開くときはいつも元のメニューから始める
          setMenuPage("main");
          setMenuOpen((open) => !open);
        }}
        // 指で押しやすいよう、押せる範囲を44px四方以上にする（利用者の指示）
        className="-mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-xl text-muted press hover:bg-sunken disabled:opacity-50"
      >
        …
      </button>

      {/* SC-07-4（利用者の指示）：操作の種類ごとに、編集・整理｜共有・公開とテキストでコピー｜文字の大きさ｜チェックと持ち物の削除の
          まとまりに線で区切る。リストの複製・削除は自分のリスト一覧（SC-05）のカードの「…」で行う（D-120）。
          項目ごとに同じ形のアイコンを付け、削除の操作は赤で示す。押せる高さは44px（D-73）。
          画面の高さに収まらないときは、メニューの中だけを動かす。
          一覧の上の「チェック済みを表示」（前面に出している）より手前に重ねる */}
      {menuOpen && (
        <div
          ref={menuPanel}
          id={menuId}
          tabIndex={-1}
          className="absolute right-0 z-30 mt-1 flex max-h-[calc(100dvh-6rem)] w-72 flex-col overflow-y-auto overscroll-contain menu py-1 outline-none"
        >
          {menuPage === "share" && isOwner ? (
            sharePage
          ) : (
            <>
              {/* ① 編集・整理 */}
              <MenuSection>
                {/* D-119：リスト名・説明・カテゴリーの編集は所有者だけ */}
                {isOwner && (
                  <li>
                    <AppLink
                      href={editHref}
                      prefetch={false}
                      className={MENU_ITEM}
                    >
                      <MenuLabel icon="edit">リストを編集</MenuLabel>
                    </AppLink>
                  </li>
                )}
                {/* D-184（利用者の指示）：グループ整理（SC-09）は、ここではなくすぐ左の「項目を整理」のアイコンから開く */}
                {/* SC-07-21・D-118：選んだ持ち物を自分の別のリストへコピー・移動する。選ぶ表示は「選んで削除」と同じ。
                D-192（利用者の指示）：行き先が分かるよう、移し先のダイアログの見出しと同じ「別のリストへ」で始める */}
                <li>
                  <button
                    type="button"
                    aria-describedby={
                      transferDisabled ? publishDescribedBy : undefined
                    }
                    disabled={
                      saving || transferDisabled || !canSelectToTransfer
                    }
                    onClick={() => {
                      setMenuOpen(false);
                      onSelectToTransfer();
                    }}
                    className={MENU_ITEM}
                  >
                    <MenuLabel icon="transfer">
                      別のリストへコピー・移動
                    </MenuLabel>
                  </button>
                </li>
              </MenuSection>
              {/* ② 公開・共有。D-169（利用者の指示）：公開・共有の5つの操作は「共有・公開」の詳細メニューにまとめ、
              テキストでコピーはここに直接置く。共同編集のメンバーは公開・リンクで共有を使えないので、「共同編集」を直接置く */}
              <MenuSection divided>
                {isOwner && (
                  <li>
                    <button
                      type="button"
                      data-menu-item="share-publish"
                      onClick={() => showMenuPage("share")}
                      className={`${MENU_ITEM} whitespace-nowrap`}
                    >
                      <MenuLabel icon="share">共有・公開</MenuLabel>
                      {/* D-169：状態が複数あっても行名が折り返さないよう、一覧と同じ印を出す。 */}
                      <span className="ml-auto flex shrink-0 items-center gap-1">
                        {publicListId !== null && <PublicBadge />}
                        {hasShareLink && <PublicBadge mode="limited" />}
                        {memberCount > 0 ? (
                          <CollaborativeBadge peopleCount={memberCount + 1} />
                        ) : (
                          invite !== null && <InvitingBadge />
                        )}
                        <Icon
                          name="chevron"
                          className="size-5 -rotate-90 text-muted"
                        />
                      </span>
                    </button>
                  </li>
                )}
                {/* SC-07-4・D-160（利用者の指示）：リストの中身を文字にして、LINE・メモ帳などへ貼る。
                リンクと違って中身を渡すだけなので、メンバー・共同編集中・運営が非公開にしたリストでも使える */}
                <li>
                  <button
                    type="button"
                    disabled={!canExportText}
                    data-menu-item="text-export"
                    onClick={() => {
                      setMenuOpen(false);
                      setExporting(true);
                    }}
                    className={MENU_ITEM}
                  >
                    <MenuLabel icon="copy">テキストでコピー</MenuLabel>
                  </button>
                </li>
                {!isOwner && collaborationItem}
              </MenuSection>
              {/* D-157（利用者の指示）：文字の大きさ。この端末の全部のリスト（まとめ表示は別、D-153）に効き、押した瞬間に変わる。
              「項目を全部削除」をいちばん下に保つ（D-142）ため、削除のまとまりの上に置く */}
              <MenuSection divided>
                <TextSizeMenuRow target="list" />
              </MenuSection>
              {/* ③ チェック操作・持ち物の削除 */}
              <MenuSection divided>
                <li>
                  <button
                    type="button"
                    onClick={() => openConfirm("reset-checks")}
                    disabled={saving}
                    data-menu-item="reset-checks"
                    className={MENU_ITEM}
                  >
                    <MenuLabel icon="reset">チェックを全部外す</MenuLabel>
                  </button>
                </li>
                {/* SC-07-4（利用者の指示）：チェック済みが0件のときは出さない。項目が減り、メニューが短くなる */}
                {checkedItemIds.length > 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckedDeleteIds([...checkedItemIds]);
                        openConfirm("delete-checked");
                      }}
                      disabled={saving || publication.sending}
                      data-menu-item="delete-checked"
                      className={`${MENU_ITEM} text-danger`}
                    >
                      <MenuLabel icon="trash" danger>
                        チェック済みを削除（{checkedItemIds.length}件）
                      </MenuLabel>
                    </button>
                  </li>
                )}
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSelectToDelete();
                    }}
                    disabled={saving || !canSelectToDelete}
                    className={`${MENU_ITEM} text-danger`}
                  >
                    <MenuLabel icon="select" danger>
                      選んで削除
                    </MenuLabel>
                  </button>
                </li>
                {/* D-142（利用者の指示）：持ち物とグループを全部消す。消すものがあるときだけ出し、「選んで削除」の下（いちばん下）に置く */}
                {(allItemIds.length > 0 || allGroupIds.length > 0) && (
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setAllDeleteTarget({
                          itemIds: [...allItemIds],
                          groupIds: [...allGroupIds],
                        });
                        openConfirm("delete-all");
                      }}
                      disabled={saving || publication.sending}
                      data-menu-item="delete-all"
                      className={`${MENU_ITEM} text-danger`}
                    >
                      <MenuLabel icon="trash" danger>
                        項目を全部削除
                      </MenuLabel>
                    </button>
                  </li>
                )}
              </MenuSection>
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirming === "reset-checks"}
        title="チェックの一括解除"
        message="このリストのチェックをすべて外しますか？"
        confirmLabel="チェックを外す"
        cancelLabel="キャンセル"
        busy={sending}
        error={error}
        onConfirm={handleResetChecks}
        onCancel={() => {
          setConfirming(null);
          reopenMenu("reset-checks");
        }}
      />

      {/* SC-07（利用者の指示）：非表示も含むチェック済みの件数と、元に戻せないことを伝える（D-95・D-100）。 */}
      <ConfirmDialog
        open={confirming === "delete-checked"}
        title="チェック済み項目の削除"
        message={`チェック済みの項目（${checkedDeleteIds.length}件）を削除しますか？`}
        caution="※ 削除すると元に戻せません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={sending}
        destructive
        error={error}
        onConfirm={() => void handleDeleteChecked()}
        onCancel={() => {
          setConfirming(null);
          reopenMenu("delete-checked");
        }}
      />

      {/* D-142：全部消す前に、消すものの件数と元に戻せないことを伝える。「キャンセル」で「…」に戻る（D-73） */}
      <ConfirmDialog
        open={confirming === "delete-all"}
        title="項目・グループの一括削除"
        message={
          <>
            このリストの
            {allDeleteParts.map((part, index) => (
              <Fragment key={part}>
                {index > 0 && "と"}
                <span className="whitespace-nowrap">{part}</span>
              </Fragment>
            ))}
            をすべて削除しますか？
          </>
        }
        caution={
          hiddenCount > 0
            ? "※ 削除すると元に戻せません。非表示の項目・グループは残ります。"
            : "※ 削除すると元に戻せません。"
        }
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={sending}
        destructive
        error={error}
        onConfirm={() => void handleDeleteAll()}
        onCancel={() => {
          setConfirming(null);
          reopenMenu("delete-all");
        }}
      />

      <PublishConfirmDialog
        publication={publication}
        onCancel={() =>
          reopenMenu(
            publication.confirming === "refresh" ? "refresh-public" : "public",
          )
        }
      />

      {collaborating && (
        <CollaborationDialog
          listId={listId}
          listTitle={listTitle}
          isOwner={isOwner}
          invite={invite}
          onInviteChange={onInviteChange}
          onMemberCountChange={onMemberCountChange}
          inviteBlockedReason={inviteBlockedReason}
          onClose={() => {
            setCollaborating(false);
            reopenMenu("collaboration");
          }}
        />
      )}

      {exporting && (
        <TextExportDialog
          source={getTextSource()}
          hasCheckStates
          onClose={() => {
            setExporting(false);
            reopenMenu("text-export");
          }}
        />
      )}

      {sharing && (
        <ShareLinkDialog
          listId={listId}
          listTitle={listTitle}
          shareToken={shareToken}
          onShareTokenChange={onShareTokenChange}
          onModerated={onModerated}
          onClose={() => {
            setSharing(false);
            reopenMenu("share-link");
          }}
        />
      )}
    </div>
  );
}

// 「…」の1項目。行全体を押せるようにし、高さは44px以上（D-73）。押している間は地を一段濃くする（D-151）。自分のリスト一覧（SC-05）のカードの「…」も同じ形（D-120）
export const MENU_ITEM =
  "flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left press hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-50";

// 区切り線で分けたまとまり。線は薄い色で、上下の余白は4pxに詰める（利用者の指示）
export function MenuSection({
  divided = false,
  children,
}: {
  divided?: boolean;
  children: ReactNode;
}) {
  return (
    <ul
      className={`flex flex-col ${divided ? "mt-1 border-t border-line-soft pt-1" : ""}`}
    >
      {children}
    </ul>
  );
}

// アイコンは補足なので、ふだんは控えめな色にする。削除の操作は文字と同じ赤
export function MenuLabel({
  icon,
  danger = false,
  children,
}: {
  icon: IconName;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <Icon name={icon} className={`size-5 ${danger ? "" : "text-muted"}`} />
      <span>{children}</span>
    </>
  );
}
