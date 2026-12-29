"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { FieldError } from "@/components/FieldError";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { focusReopenedMenu, useInputModality } from "@/components/menuFocus";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import { firstErrors, focusFirstError } from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { goBackTo } from "@/lib/backNavigation";
import { carryNotice } from "./carriedNotice";
import { rememberRemovedPublication } from "./listPublications";
import { MENU_ITEM, MenuLabel, MenuSection } from "./ListMenu";
import { forgetPublicListInMemory } from "./publicResultsMemory";
import { PUBLIC_LISTS_PATH } from "./publicSearch";
import { openShareSheet, useCanShare } from "./shareSheet";
import { TextExportDialog } from "./TextExportDialog";
import type { TextSource } from "./listText";

const REASONS = [
  { value: "harassment", label: "誹謗中傷・嫌がらせ" },
  { value: "personal_info", label: "個人情報の掲載" },
  { value: "spam", label: "宣伝・迷惑行為" },
  { value: "other", label: "その他" },
] as const;
const FIELDS = ["reason"] as const;

// D-129：共有画面を開けなかったときは、同じ「…」の「リンクをコピー」から送ってもらう
const SHARE_FAILED_MESSAGE =
  "送れませんでした。「リンクをコピー」から送ってください。";

type Props = {
  listId: number;
  // D-129：「リストを共有」でリンクと一緒に送る文に入れる
  listTitle: string;
  // コピー・通報の結果。通知は画面下の枠（PublicListView）に出す
  onNotice: (text: string) => void;
  // D-160：「テキストでコピー」の中身
  textSource: TextSource;
  // D-160：限定公開のリスト（SC-18）では「テキストでコピー」だけを出す。リンクを渡す相手は所有者が決め、
  // 公開一覧にも出さないので、リンクの操作と「通報する」は置かない（D-114）
  textOnly?: boolean;
  // D-230（利用者の指示）：公開した本人が SC-11 で開いているか。「通報する」の代わりに「削除」を出す
  isOwner?: boolean;
  // D-230：削除した後に戻る先。SC-11 の「←」と同じ（開いた元の画面）
  backHref?: string;
};

/**
 * SC-11-5・7：公開リスト詳細の「←」の行の右端の「…」（利用者の指示）。リストの長さに関係なくいつも同じ場所に置き、
 * ふだんは目立たせない。SC-07 の「…」と同じ形（D-73）。
 * 上のまとまりはほかの人へ渡す操作で、公開ページのリンク（スマホでは「リストを共有」（端末の共有画面）も出す、D-129）と、
 * リストの中身を文字にする「テキストでコピー」（D-160）。限定公開のリスト（SC-18）は「テキストでコピー」だけ。
 * 下のまとまりは「通報する」と、通報のダイアログ。公開した本人には「通報する」の代わりに「削除」を出す（D-230）。
 */
export function PublicListMenu({
  listId,
  listTitle,
  onNotice,
  textSource,
  textOnly = false,
  isOwner = false,
  backHref = PUBLIC_LISTS_PATH,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const canShare = useCanShare();
  // 共有画面を開いている間は、もう一度開かない
  const sharing = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const menuId = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainer = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // D-189：開き直したときのカーソルを、メニューそのものに置けるようにする（focusReopenedMenu）
  const menuPanel = useRef<HTMLDivElement>(null);
  useDismiss(menuContainer, menuOpen, closeMenu);
  useInputModality();
  // ダイアログを閉じた後にカーソルを移す先。「キャンセル」では「…」を開き直して「通報する」へ（SC-07-4 と同じ、D-73）、
  // 「テキストでコピー」を閉じたときも「…」を開き直してその項目へ（D-189、利用者の指示）。
  // 通報を送った後・リンクをコピーした後・共有画面を開いた後は「…」へ戻す（押した項目はメニューごと消えるため）。
  // ダイアログの close() が開く前の場所へ戻すので、閉じた後で移す
  const focusAfterClose = useRef<
    "report" | "text-export" | "delete" | "more" | null
  >(null);
  const busy = useRef(false);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // D-160：「テキストでコピー」のダイアログを開いているか
  const [exporting, setExporting] = useState(false);
  // D-230：公開リストを削除する確認を開いているか・送っているか
  const [deleting, setDeleting] = useState(false);
  const [deleteSending, setDeleteSending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const fields = useFieldErrors(FIELDS);
  // Esc・外枠を押したときは「キャンセル」と同じ（外枠は利用者の指示）。送信中は閉じない
  const backdrop = useBackdropDismiss(closeIfIdle);

  function closeIfIdle() {
    if (busy.current) return;
    setOpen(false);
    reopenMenu("report");
  }

  function reopenMenu(item: "report" | "text-export" | "delete") {
    focusAfterClose.current = item;
    setMenuOpen(true);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open) openModal(dialog);
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  // 上の effect でダイアログを閉じた後に動くよう、後ろに置く
  useEffect(() => {
    const target = focusAfterClose.current;
    if (
      open ||
      exporting ||
      deleting ||
      target === null ||
      (target !== "more" && !menuOpen)
    )
      return;
    focusAfterClose.current = null;
    if (target === "more") {
      menuContainer.current?.querySelector("button")?.focus();
      return;
    }
    // D-189：開き直したメニューの項目へ移すのは、キーボードで操作していたときだけ。指・マウスではメニューそのものに置く
    focusReopenedMenu(
      menuPanel.current,
      menuPanel.current?.querySelector<HTMLElement>(
        `[data-menu-item="${target}"]`,
      ),
    );
  }, [open, menuOpen, exporting, deleting]);

  useEffect(() => {
    // C-04：サーバーの入力エラーでも、送信中の無効化を解除してから理由欄へ戻す
    if (!submitting) focusFirstError(fields.errors, FIELDS);
  }, [submitting, fields.errors]);

  // 「←」の戻り先（from）は付けず、公開ページそのもののリンクにする
  function pageUrl() {
    return `${window.location.origin}/public/lists/${listId}`;
  }

  function closeMenuToButton() {
    focusAfterClose.current = "more";
    setMenuOpen(false);
  }

  async function copyLink() {
    closeMenuToButton();
    try {
      await navigator.clipboard.writeText(pageUrl());
      onNotice("リンクをコピーしました。");
    } catch {
      // http で開いているときなど、クリップボードを使えない端末
      onNotice("コピーできませんでした。アドレス欄からコピーしてください。");
    }
  }

  async function shareToApps() {
    if (sharing.current) return;
    closeMenuToButton();
    sharing.current = true;
    const result = await openShareSheet(
      `「${listTitle}」のリストです。`,
      pageUrl(),
    );
    sharing.current = false;
    // 共有画面を閉じた（送らなかった）ときは何も出さない
    if (result === "failed") onNotice(SHARE_FAILED_MESSAGE);
  }

  function start() {
    setMenuOpen(false);
    setReason("");
    fields.reset();
    setFormError(null);
    setOpen(true);
  }

  function startDelete() {
    setMenuOpen(false);
    setDeleteError(null);
    setDeleting(true);
  }

  // D-230（利用者の指示）：自分の公開リスト（SC-21）の削除と同じ API-82 で消す。元のリストは変わらない（D-136）
  async function removePublication() {
    if (busy.current) return;
    busy.current = true;
    setDeleteSending(true);
    setDeleteError(null);
    try {
      await clientApi<void>(`/me/public-lists/${listId}`, { method: "DELETE" });
      leaveAfterRemoval("公開リストを削除しました。");
    } catch (error) {
      if (redirectIfAuthError(error)) return;
      // ほかの画面・端末で先に削除していたときも、削除できたときと同じく戻る
      if (error instanceof ApiError && error.status === 404) {
        leaveAfterRemoval("この公開リストはすでに削除されています。");
        return;
      }
      setDeleteError(NETWORK_ERROR_MESSAGE);
    } finally {
      busy.current = false;
      setDeleteSending(false);
    }
  }

  // D-230（利用者が案から選んだ）：削除したら、開いた元の画面（「←」の行き先）へ戻り、そこで結果を出す。
  // 戻った先の一覧・リストが、読み直しを待たずに消したリスト・公開中の印を出さないよう、覚えた内容からも外す（D-148）
  function leaveAfterRemoval(message: string) {
    rememberRemovedPublication(listId);
    forgetPublicListInMemory(listId);
    carryNotice(message, { removedPublicId: listId });
    setDeleting(false);
    goBackTo(router, backHref, "replace");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setFormError(null);

    if (!REASONS.some((entry) => entry.value === reason)) {
      fields.show({ reason: "通報理由を選択してください。" });
      return;
    }

    busy.current = true;
    setSubmitting(true);
    fields.reset();
    try {
      await clientApi(`/public/lists/${listId}/reports`, {
        method: "POST",
        body: { reason },
      });
      focusAfterClose.current = "more";
      setOpen(false);
      onNotice("通報を受け付けました。");
    } catch (error) {
      if (error instanceof ApiError && error.code === "validation_error") {
        const errors = firstErrors(error.errors, FIELDS);
        if (fields.hasAny(errors)) fields.show(errors);
        else setFormError(error.message);
      } else if (
        error instanceof ApiError &&
        error.code === "too_many_requests"
      ) {
        setFormError("しばらくしてから再度お試しください。");
      } else if (error instanceof ApiError && error.code === "not_found") {
        // 開いている間に非公開・削除になった場合は、古い公開内容を表示し続けない
        router.refresh();
      } else {
        setFormError(NETWORK_ERROR_MESSAGE);
        // D-80：公開画面では移動せず、期限切れCookieを消した後の表示（コピーのボタン）も読み直す
        if (error instanceof ApiError && error.code === "unauthenticated")
          router.refresh();
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div ref={menuContainer} className="relative">
      <button
        type="button"
        aria-label="このリストの操作"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((current) => !current)}
        // SC-07 の「…」と同じ形。押せる範囲は44px四方（D-73）
        className="-mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-xl text-muted press hover:bg-sunken"
      >
        …
      </button>
      {menuOpen && (
        <div
          ref={menuPanel}
          id={menuId}
          tabIndex={-1}
          className="absolute right-0 z-30 mt-1 flex w-60 flex-col menu py-1 outline-none"
        >
          {/* SC-07 の「…」と同じく、種類ごとに線で区切る（ほかの人へ渡す｜通報） */}
          <MenuSection>
            {!textOnly && canShare && (
              <li>
                <button
                  type="button"
                  onClick={shareToApps}
                  className={MENU_ITEM}
                >
                  <MenuLabel icon="share">リストを共有</MenuLabel>
                </button>
              </li>
            )}
            {!textOnly && (
              <li>
                <button type="button" onClick={copyLink} className={MENU_ITEM}>
                  <MenuLabel icon="link">リンクをコピー</MenuLabel>
                </button>
              </li>
            )}
            {/* D-160（利用者の指示）：リストの中身を文字にして、メモ帳などへ貼る。項目が1件もなければ押せない */}
            <li>
              <button
                type="button"
                disabled={textSource.items.length === 0}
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
          </MenuSection>
          {!textOnly && (
            <MenuSection divided>
              <li>
                {isOwner ? (
                  <button
                    type="button"
                    data-menu-item="delete"
                    onClick={startDelete}
                    className={`${MENU_ITEM} text-danger`}
                  >
                    <MenuLabel icon="trash" danger>
                      削除
                    </MenuLabel>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-menu-item="report"
                    onClick={start}
                    className={MENU_ITEM}
                  >
                    <MenuLabel icon="flag">通報する</MenuLabel>
                  </button>
                )}
              </li>
            </MenuSection>
          )}
        </div>
      )}
      {/* D-160：公開リストはチェックの状態を持たないので、「チェック済みも入れる」は出さない（D-32） */}
      {exporting && (
        <TextExportDialog
          source={textSource}
          hasCheckStates={false}
          onClose={() => {
            setExporting(false);
            reopenMenu("text-export");
          }}
        />
      )}
      {/* D-230：自分の公開リスト（SC-21）の削除と同じ確認。キャンセルでは「…」を開き直して「削除」へ（D-189） */}
      {isOwner && (
        <ConfirmDialog
          open={deleting}
          title="公開リストを削除しますか？"
          message={[
            `「${listTitle}」の公開を終了します。`,
            "公開ページは見られなくなります。",
          ]}
          caution="※ ほかの人が自分用にコピーしたリストは残ります。"
          confirmLabel="削除する"
          cancelLabel="キャンセル"
          error={deleteError}
          busy={deleteSending}
          destructive
          onCancel={() => {
            setDeleting(false);
            reopenMenu("delete");
          }}
          onConfirm={() => void removePublication()}
        />
      )}
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          closeIfIdle();
        }}
        {...backdrop}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50"
      >
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              通報
            </h2>
            <DialogCloseButton onClick={closeIfIdle} disabled={submitting} />
          </div>
          {formError && (
            <p role="alert" className="text-danger">
              {formError}
            </p>
          )}
          <fieldset disabled={submitting} className="flex flex-col gap-3">
            <legend className="mb-3 font-bold">通報理由</legend>
            {REASONS.map((entry, index) => (
              <label key={entry.value} className="flex items-start gap-2">
                <input
                  id={index === 0 ? "reason" : `reason-${entry.value}`}
                  type="radio"
                  name="reason"
                  value={entry.value}
                  checked={reason === entry.value}
                  aria-describedby="reason-error"
                  onChange={(event) => {
                    setReason(event.target.value);
                    fields.clear("reason");
                  }}
                  className="mt-0.5 shrink-0"
                />
                {entry.label}
              </label>
            ))}
            <FieldError id="reason-error" message={fields.errors.reason} />
          </fieldset>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={closeIfIdle}
              className="btn-outline"
            >
              キャンセル
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? "送信中…" : "送信"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
