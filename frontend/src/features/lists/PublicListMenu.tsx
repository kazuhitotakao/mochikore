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
import { FieldError } from "@/components/FieldError";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { focusReopenedMenu, useInputModality } from "@/components/menuFocus";
import { useDismiss } from "@/components/useDismiss";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import { firstErrors, focusFirstError } from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { MENU_ITEM, MenuLabel, MenuSection } from "./ListMenu";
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
  // D-129：「このページを送る」でリンクと一緒に送る文に入れる
  listTitle: string;
  // コピー・通報の結果。通知は画面下の枠（PublicListView）に出す
  onNotice: (text: string) => void;
  // D-160：「テキストでコピー」の中身
  textSource: TextSource;
  // D-160：限定公開のリスト（SC-18）では「テキストでコピー」だけを出す。リンクを渡す相手は所有者が決め、
  // 公開一覧にも出さないので、リンクの操作と「通報する」は置かない（D-114）
  textOnly?: boolean;
};

/**
 * SC-11-5・7：公開リスト詳細の「←」の行の右端の「…」（利用者の指示）。リストの長さに関係なくいつも同じ場所に置き、
 * ふだんは目立たせない。SC-07 の「…」と同じ形（D-73）。
 * 上のまとまりはほかの人へ渡す操作で、公開ページのリンク（スマホでは「このページを送る」（端末の共有画面）も出す、D-129）と、
 * リストの中身を文字にする「テキストでコピー」（D-160）。限定公開のリスト（SC-18）は「テキストでコピー」だけ。
 * 下のまとまりは「通報する」と、通報のダイアログ。
 */
export function PublicListMenu({
  listId,
  listTitle,
  onNotice,
  textSource,
  textOnly = false,
}: Props) {
  const router = useRouter();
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
  const focusAfterClose = useRef<"report" | "text-export" | "more" | null>(
    null,
  );
  const busy = useRef(false);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // D-160：「テキストでコピー」のダイアログを開いているか
  const [exporting, setExporting] = useState(false);
  const fields = useFieldErrors(FIELDS);
  // Esc・外枠を押したときは「キャンセル」と同じ（外枠は利用者の指示）。送信中は閉じない
  const backdrop = useBackdropDismiss(closeIfIdle);

  function closeIfIdle() {
    if (busy.current) return;
    setOpen(false);
    reopenMenu("report");
  }

  function reopenMenu(item: "report" | "text-export") {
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
  }, [open, menuOpen, exporting]);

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
      onNotice("リンクをコピーしました");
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
      onNotice("通報を受け付けました");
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
                  <MenuLabel icon="share">このページを送る</MenuLabel>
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
                <button
                  type="button"
                  data-menu-item="report"
                  onClick={start}
                  className={MENU_ITEM}
                >
                  <MenuLabel icon="flag">通報する</MenuLabel>
                </button>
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
          <h2 id={titleId} className="text-lg font-bold">
            通報
          </h2>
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
