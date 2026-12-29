"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { FieldError } from "@/components/FieldError";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { reloadTo } from "@/lib/reloadTo";
import { PasswordInput } from "./PasswordInput";
import { useAuthErrorRedirect } from "./useAuthErrorRedirect";
import { useFieldErrors } from "./useFieldErrors";
import { firstErrors, focusFirstError, validatePassword } from "./validation";

const FIELDS = ["public_lists", "password"] as const;
const CHOICE_ERROR = "公開した内容の扱いを選んでください。";

// SC-12-7・8：削除する内容と現在のパスワードを確認してからAPI-22を送る
export function DeleteAccountDialog({
  hasPublishedLists,
}: {
  hasPublishedLists: boolean;
}) {
  const redirectOnAuthError = useAuthErrorRedirect();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  const [open, setOpen] = useState(false);
  const [choiceRequired, setChoiceRequired] = useState(false);
  const showPublicationChoice = hasPublishedLists || choiceRequired;
  const [submitting, setSubmitting] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const fields = useFieldErrors(FIELDS);
  // Esc・外枠を押したときは「キャンセル」と同じ（外枠は利用者の指示）。送信中は閉じない
  const backdrop = useBackdropDismiss(closeIfIdle);

  function closeIfIdle() {
    if (!busy.current) setOpen(false);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    // D-143：開いたときはダイアログそのものにカーソルを置く（Enter だけでは削除へ進まない）
    if (open) openModal(dialog);
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!submitting) focusFirstError(fields.errors, FIELDS);
  }, [submitting, fields.errors]);

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const timer = setTimeout(() => setWaitSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  function start() {
    fields.reset();
    setFormError(null);
    // ダイアログを閉じても待ち時間は保持し、開き直しただけでは再送できない
    setOpen(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || waitSeconds > 0) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const choice = data.get("public_lists");
    setFormError(null);
    const errors = {
      password: validatePassword(password),
      public_lists:
        showPublicationChoice && choice === null ? CHOICE_ERROR : undefined,
    };
    if (fields.hasAny(errors)) {
      fields.show(errors);
      return;
    }

    busy.current = true;
    setSubmitting(true);
    fields.reset();
    try {
      await clientApi("/me", {
        method: "DELETE",
        body: {
          password,
          ...(choice === null ? {} : { public_lists: choice }),
        },
      });
      // SC-12-8：削除とCookie消去が確定してからトップへ移動する。自動では再送しない。
      // 古い本人データを表示しないよう、読み込み直して手元に残した画面を捨てる（D-148）
      reloadTo("/");
    } catch (error) {
      if (redirectOnAuthError(error, "/account")) return;
      if (error instanceof ApiError && error.code === "invalid_password") {
        fields.show({ password: "パスワードが正しくありません。" });
      } else if (
        error instanceof ApiError &&
        error.code === "validation_error"
      ) {
        const errors = firstErrors(error.errors, FIELDS);
        if (errors.public_lists) setChoiceRequired(true);
        if (fields.hasAny(errors)) fields.show(errors);
        else setFormError(error.message);
      } else if (
        error instanceof ApiError &&
        error.code === "too_many_requests"
      ) {
        setWaitSeconds(error.retryAfter ?? 60);
      } else {
        // C-04：通信失敗・500ではダイアログと入力を残し、本人がやり直せるようにする
        setFormError(NETWORK_ERROR_MESSAGE);
      }
      busy.current = false;
      setSubmitting(false);
    }
  }

  return (
    // SC-12-7：ログアウトの下に、同じ幅の赤い枠のボタンで置く（D-191）
    <div className="flex flex-col">
      <button
        type="button"
        onClick={start}
        className="btn-danger-outline w-full"
      >
        アカウントを削除
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onCancel={(event) => {
          event.preventDefault();
          closeIfIdle();
        }}
        {...backdrop}
        // D-188（利用者の指示）：狭い画面では説明と公開リストの選択欄をスクロールできるようにし、パスワードとボタンを見せる。
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50 open:flex open:flex-col"
      >
        {/* 閉じるたびに入力と表示切替を作り直し、パスワードを残さない */}
        <form
          key={String(open)}
          onSubmit={submit}
          noValidate
          className="flex min-h-0 flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              アカウント削除
            </h2>
            <DialogCloseButton
              onClick={() => setOpen(false)}
              disabled={submitting}
            />
          </div>
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain">
            {/* 狭い画面（iPhone SE くらいの高さ）でも2つの選択肢が最初から見えるよう、削除するデータの説明より上に置く。
                説明の下に置いていたときは、選択肢が欄の途中で切れ、「すべて削除する」はスクロールしないと見えなかった（利用者の報告・案から選んだ） */}
            {showPublicationChoice && (
              <fieldset
                disabled={submitting}
                className="space-y-2"
                aria-describedby="public-lists-description public-lists-caution public-lists-error"
              >
                <legend className="mb-2 font-bold">公開リストの取り扱い</legend>
                <p id="public-lists-description">
                  退会後、公開リストをどうするか選択してください。
                </p>
                <label className="tap-target flex items-start gap-2 py-1">
                  <input
                    id="public_lists"
                    type="radio"
                    name="public_lists"
                    value="keep"
                    className="mt-1 shrink-0"
                    aria-labelledby="public-lists-keep-label"
                    aria-describedby="public-lists-keep-description"
                    onChange={() => fields.clear("public_lists")}
                  />
                  <span className="flex flex-col gap-1">
                    <span id="public-lists-keep-label">すべて残す</span>
                    <span
                      id="public-lists-keep-description"
                      className="text-sm text-muted"
                    >
                      退会後も同じURLで誰でも閲覧できます。表示名は公開されなくなります。
                    </span>
                  </span>
                </label>
                <label className="tap-target flex items-start gap-2 py-1">
                  <input
                    type="radio"
                    name="public_lists"
                    value="delete"
                    className="mt-1 shrink-0"
                    aria-labelledby="public-lists-delete-label"
                    aria-describedby="public-lists-delete-description"
                    onChange={() => fields.clear("public_lists")}
                  />
                  <span className="flex flex-col gap-1">
                    <span id="public-lists-delete-label">すべて削除する</span>
                    <span
                      id="public-lists-delete-description"
                      className="text-sm text-muted"
                    >
                      すべての公開ページが見られなくなります。
                    </span>
                  </span>
                </label>
                <FieldError
                  id="public-lists-error"
                  message={fields.errors.public_lists}
                />
                <p
                  id="public-lists-caution"
                  className="pt-1 text-sm text-muted"
                >
                  ※
                  ほかの人が自分用にコピーしたリストは、どちらを選んでも残ります。
                </p>
              </fieldset>
            )}
            <div id={descriptionId} className="space-y-2 text-sm">
              <p>アカウントと、次のデータを削除します。</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  自分のリスト（コピーしたリストを含む。共同編集のメンバーも使えなくなります）
                </li>
                <li>項目・チェック状態・グループ</li>
                <li>お気に入り・保存したグループ</li>
                <li>表示名・写真</li>
                <li>ログイン情報・パスワード再設定の情報</li>
              </ul>
              {!showPublicationChoice && (
                <p>ほかの人が自分用にコピーしたリストは残ります。</p>
              )}
              <p>
                メンバーとして参加しているリストからは外れ、足した項目はそのリストに残ります。
              </p>
              <p>削除すると元に戻せません。</p>
            </div>
          </div>
          {formError && (
            <p role="alert" className="text-danger">
              {formError}
            </p>
          )}
          {/* fieldset は中身のもともとの幅より狭くならない。iPhone の Safari は入力欄のもともとの幅を書体の平均の文字幅で決め、
              Noto Sans JP（ほぼ1文字分）では約314pxになり、目のボタンと一緒にダイアログの右へはみ出した（利用者の報告）。
              min-w-0 で、欄をダイアログの幅に合わせて縮める */}
          <fieldset
            disabled={submitting}
            className="flex min-w-0 flex-col gap-2"
          >
            <label htmlFor="password" className="font-bold">
              現在のパスワード
            </label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              describedBy="password-error"
              invalid={Boolean(fields.errors.password)}
              onChange={() => fields.clear("password")}
            />
            <FieldError id="password-error" message={fields.errors.password} />
          </fieldset>
          {waitSeconds > 0 && (
            <p role="status">あと{waitSeconds}秒で再度お試しいただけます</p>
          )}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setOpen(false)}
              className="btn-outline"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={submitting || waitSeconds > 0}
              className="btn-danger"
            >
              {submitting ? "削除中…" : "削除する"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
