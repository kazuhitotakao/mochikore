"use client";

import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { CategoryPicker } from "@/components/CategoryPicker";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { FieldError } from "@/components/FieldError";
import { Icon } from "@/components/Icon";
import { LimitedInput } from "@/components/LimitedInput";
import { openModal } from "@/components/openModal";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import { firstErrors, trimLikeLaravel } from "@/features/auth/validation";
import { useKeyboardFit } from "@/features/combined-views/useKeyboardFit";
import { itemAdditionLimitMessage } from "@/features/lists/itemErrors";
import { groupKey } from "@/features/lists/PreviewList";
import { allItems, dropGroup } from "@/features/lists/previewDraft";
import { groupDeleteMessage } from "@/features/lists/SwipeDeleteRow";
import { useRowEscape } from "@/features/lists/useRowEscape";
import {
  TITLE_MAX_LENGTH,
  validateCategory,
  validateTitle,
} from "@/features/lists/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { Category, PackingList, PhotoReading } from "@/types/api";
import { PhotoViewDialog } from "./PhotoViewDialog";
import type { SentPhoto } from "./readingPhoto";
import {
  applyBulkAction,
  bulkActionOf,
  draftFromReading,
  findDuplicates,
  resetChanged,
  toPayload,
  type BulkAction,
  type Duplicates,
  type ReviewDraft,
  type ReviewGroup,
} from "./reviewDraft";
import { ReviewList, type AddingTo } from "./ReviewList";
import { SentPhotoImage } from "./SentPhotoImage";

// 画面の上からの並び。C-04 で最初のエラーへカーソルを移すのに使う。
// 後ろに残っているリストの作成（SC-06）にも同じ項目の欄があるので、ID の前に photo- を付けて分ける
const FIELDS = ["title", "category_id"] as const;
const FIELD_PREFIX = "photo-";

const BULK_LABELS: Record<BulkAction, string> = {
  "select-all": "すべて選択",
  "select-unique": "重複以外を選択",
  clear: "選択を解除",
};

/** SC-06 で先に入れた内容。リスト名とカテゴリーはこの画面の最初の値に、ほかはそのまま登録に使う（SC-22-6） */
export type NewListInput = {
  title: string;
  categoryId: number | null;
  description: string;
  // 「くり返し使うリスト」のスイッチを押して選んだ値。押していなければ null（D-286）
  recurringChoice: boolean | null;
  categories: readonly Category[];
};

export type ReviewHandle = {
  // ブラウザの戻る。まだ閉じないとき（破棄を確かめる・中の面だけを閉じた・送信中）は "stay"
  back: () => "stay" | void;
  // 「自分で入力する」から開いたとき、一覧の最後の追加欄を開く（スマホでキーボードを出すため、押した操作の中で呼ぶ）
  startTyping: () => void;
};

type Props = {
  ref: Ref<ReviewHandle>;
  photo: SentPhoto;
  reading: PhotoReading;
  list: NewListInput;
  // 確かめた後（項目がなければ確かめずに）、開く前の画面へ戻る
  onClose: () => void;
  // 確かめた後、読み取る所の選択（SC-22-2）へ戻る
  onCropAgain: () => void;
  onCreated: (list: PackingList) => void;
};

/**
 * SC-22-5〜12 確認画面（F-53、D-306）。読み取った項目を写真と見比べて直し、選んだものだけを、新しいリストとして1回で作る（API-100）。
 * 登録するまではこの画面の中だけの変更で、読み取った内容は useState だけに持つ（localStorage・Cache Storage・URL に入れない）。
 * 読み取った内容をなくさないよう、「×」・Esc・ブラウザの戻るでは破棄を確かめ、外枠では閉じない
 */
export function ReviewDialog({
  ref,
  photo,
  reading,
  list,
  onClose,
  onCropAgain,
  onCreated,
}: Props) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [title, setTitle] = useState(() =>
    trimLikeLaravel(list.title) === "" ? (reading.title ?? "") : list.title,
  );
  const [categoryId, setCategoryId] = useState(
    list.categoryId ?? reading.category_id,
  );
  const [draft, setDraft] = useState<ReviewDraft>(() =>
    draftFromReading(reading),
  );
  // 「…」を開いている行・名前を直している行（PreviewList の itemKey・groupKey）と、項目を足す欄を開いている所
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<AddingTo | null>(null);
  // 行を動かしている間は、始めたときの重複の印のままにする（途中で印が出入りすると、行の高さが変わって下の行がずれる）
  const [frozenDuplicates, setFrozenDuplicates] = useState<Duplicates | null>(
    null,
  );
  const [viewingPhoto, setViewingPhoto] = useState(false);
  // 破棄を確かめている操作（閉じる・切り抜き直す）
  const [discarding, setDiscarding] = useState<"close" | "crop" | null>(null);
  // 中の項目ごと削除しようとしているグループと、見出しの「…」から選んだか（D-189：「キャンセル」でその「…」を開き直す）
  const [deletingGroup, setDeletingGroup] = useState<{
    group: ReviewGroup;
    fromMenu: boolean;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldErrors = useFieldErrors(FIELDS, FIELD_PREFIX);
  const [reopened, setReopened] = useState(0);
  const { onDraggingChange, isRowEscape } = useRowEscape(openKey !== null);

  // キーボードが出ている間は、見出しと下の帯を隠し、写真と一覧を見えている範囲に収める（まとめ表示の分割表示と同じ、D-125）
  useKeyboardFit(true, dialogRef, dialogRef);

  // 後ろの画面が一瞬見えないよう、描く前に開く
  useLayoutEffect(() => {
    openModal(dialogRef.current);
  }, []);

  // 1つも読み取れずに「自分で入力する」で開いたときは、見比べる項目がないので出さない
  const hasUnread = reading.result === "ok" && reading.has_unread;
  const duplicates = frozenDuplicates ?? findDuplicates(draft);
  const items = allItems(draft);
  const selectedCount = items.filter((item) => item.selected).length;
  const bulkAction = bulkActionOf(draft, duplicates);

  function changeDraft(update: (current: ReviewDraft) => ReviewDraft) {
    setError(null);
    setDraft(update);
  }

  // まだ一覧に足していない、書きかけの文字があるか
  function hasTypedText() {
    const fields =
      listRef.current?.querySelectorAll<HTMLTextAreaElement>(
        "[data-add-fields] textarea",
      ) ?? [];
    return [...fields].some((field) => trimLikeLaravel(field.value) !== "");
  }

  // SC-22-11：読み取った内容を破棄する前に確かめる。項目が1件もなければ、確かめずに進む
  function discard(then: "close" | "crop") {
    if (items.length > 0 || hasTypedText()) {
      setDiscarding(then);
      return "stay";
    }
    finishDiscard(then);
  }

  function finishDiscard(then: "close" | "crop") {
    if (then === "close") onClose();
    else onCropAgain();
  }

  useImperativeHandle(ref, () => ({
    back() {
      if (sending) return "stay";
      // 重ねた面を開いていれば、その面だけを閉じる
      if (discarding || deletingGroup) {
        setDiscarding(null);
        setDeletingGroup(null);
        return "stay";
      }
      if (viewingPhoto) {
        setViewingPhoto(false);
        return "stay";
      }
      return discard("close");
    },
    startTyping() {
      flushSync(() => setAddingTo({ groupId: null }));
    },
  }));

  async function submit() {
    if (sending) return;
    setError(null);
    // 欄の外を押すと、欄は確定して閉じる。まだ開いているのは理由を出して残っている欄なので、そこへ戻す
    const invalid = listRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    if (invalid) {
      invalid.focus();
      return;
    }
    // C-04：送信前に全項目を確かめる。最終的な判定は Laravel が行う
    const errors = {
      title: validateTitle(title),
      category_id: validateCategory(categoryId),
    };
    if (fieldErrors.hasAny(errors)) {
      fieldErrors.show(errors);
      return;
    }

    setSending(true);
    fieldErrors.reset();
    try {
      // 前後空白の削除・空欄→null は Laravel が行うので、入力のまま送る（D-92）。
      // 返事が届かずに送り直しても、読み取りの番号（reading_id）で1回だけ作られる（D-308）
      const created = await clientApi<PackingList>("/lists/with-items", {
        method: "POST",
        body: {
          reading_id: reading.reading_id,
          title,
          category_id: categoryId,
          description: list.description,
          // D-286：スイッチを押したときだけ送る（送らなければ、カテゴリーの初期設定に従うリストになる）
          ...(list.recurringChoice === null
            ? {}
            : { is_recurring: list.recurringChoice }),
          ...toPayload(draft),
        },
      });
      // 移動が終わるまで送信中のままにして、二重に送らない
      onCreated(created);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // 送信中はカーソルを置けないので、先に押せる状態へ戻す
      flushSync(() => setSending(false));
      const serverErrors =
        failure instanceof ApiError && failure.code === "validation_error"
          ? firstErrors(failure.errors, FIELDS)
          : {};
      if (fieldErrors.hasAny(serverErrors)) fieldErrors.show(serverErrors);
      else setError(createErrorMessage(failure));
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          // 行を動かしている間・メニューを開いている間の Esc は、行の側が取りやめる
          if (isRowEscape()) return;
          // 名前を直している間・項目を足す欄を開いている間の Esc は、その欄だけを閉じる
          if (editingKey !== null) setEditingKey(null);
          else if (addingTo !== null) setAddingTo(null);
          else if (!sending) discard("close");
        }}
        // Esc は openModal が届けるが、ほかの方法（Android の「戻る」など）では、止めてもブラウザが閉じることがある。
        // 直した内容をなくさないよう開き直す
        onClose={() => {
          openModal(dialogRef.current);
          setReopened((count) => count + 1);
        }}
        className="m-0 mx-auto h-dvh max-h-none w-full max-w-[640px] overflow-hidden bg-background p-0 text-foreground backdrop:bg-overlay/50"
      >
        <div className="relative top-[var(--split-viewport-top,0px)] flex h-[var(--split-viewport-height,100%)] flex-col">
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-6 pb-3 [[data-keyboard-fit]_&]:hidden">
            <h2 id={titleId} className="text-lg font-bold">
              読み取り結果
            </h2>
            <DialogCloseButton
              onClick={() => discard("close")}
              disabled={sending}
            />
          </div>

          {/* ふだんは下の一覧だけを動かし、写真は残す。低い画面（スマホの横向き）では写真も一緒に動かす（short:） */}
          <div
            data-split-scroll
            className="flex min-h-0 flex-1 flex-col [overflow-anchor:none] short:overflow-y-auto short:overscroll-contain [[data-keyboard-fit]_&]:pt-3"
          >
            <div className="relative mx-5 mb-3 shrink-0">
              <div
                role="region"
                aria-label="送った写真"
                tabIndex={0}
                className="max-h-[max(20dvh,8rem)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <SentPhotoImage photo={photo} className="h-auto w-full" />
              </div>
              <button
                type="button"
                aria-label="写真を広げる"
                onClick={() => setViewingPhoto(true)}
                className="absolute right-2 bottom-2 flex size-11 items-center justify-center rounded-full border border-line bg-white text-brand shadow-sm press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <Icon name="expand" className="size-5" />
              </button>
            </div>

            <div
              data-split-scroll
              className="scrollbar-gutter-stable min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 [overflow-anchor:none] short:flex-none short:overflow-visible"
            >
              {(hasUnread || reading.truncated) && (
                <div className="mb-4 space-y-1 text-sm">
                  {hasUnread && (
                    <p>
                      <span className="inline-block">
                        読めないところがありました。
                      </span>
                      <span className="inline-block">
                        写真と見比べてください。
                      </span>
                    </p>
                  )}
                  {reading.truncated && (
                    <p>項目が多いため、一部だけを出しています。</p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor={`${FIELD_PREFIX}title`}
                  className="mb-1 block font-bold"
                >
                  リスト名
                </label>
                <LimitedInput
                  maxChars={TITLE_MAX_LENGTH}
                  id={`${FIELD_PREFIX}title`}
                  type="text"
                  value={title}
                  disabled={sending}
                  autoComplete="off"
                  enterKeyHint="done"
                  aria-required
                  aria-describedby={`${FIELD_PREFIX}title-error`}
                  aria-invalid={Boolean(fieldErrors.errors.title)}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    fieldErrors.clear("title");
                  }}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                    // 日本語の変換を確定する Enter では、キーボードを下げない（Safari は変換の後に届くので 229 でも見分ける）
                    if (
                      event.key !== "Enter" ||
                      event.nativeEvent.isComposing ||
                      event.nativeEvent.keyCode === 229
                    )
                      return;
                    event.currentTarget.blur();
                  }}
                  className="field w-full"
                />
                <FieldError
                  id={`${FIELD_PREFIX}title-error`}
                  message={fieldErrors.errors.title}
                />
              </div>

              <div className="mt-4">
                <CategoryPicker
                  id={`${FIELD_PREFIX}category_id`}
                  label="カテゴリー"
                  options={list.categories.map(({ id, name }) => ({
                    value: id,
                    label: name,
                  }))}
                  value={categoryId}
                  placeholder="選んでください"
                  disabled={sending}
                  describedBy={`${FIELD_PREFIX}category_id-error`}
                  invalid={Boolean(fieldErrors.errors.category_id)}
                  onChange={(id) => {
                    setCategoryId(id);
                    fieldErrors.clear("category_id");
                  }}
                />
                <FieldError
                  id={`${FIELD_PREFIX}category_id-error`}
                  message={fieldErrors.errors.category_id}
                />
              </div>

              {/* まとめて選ぶボタンがあってもなくても、下の一覧の位置を変えない */}
              <div className="mt-5 mb-2 flex min-h-8 items-center justify-between gap-3">
                <h3 className="font-bold">項目</h3>
                {bulkAction !== null && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      changeDraft((current) =>
                        applyBulkAction(current, bulkAction, duplicates),
                      )
                    }
                    className="tap-target btn-outline btn-sm"
                  >
                    {BULK_LABELS[bulkAction]}
                  </button>
                )}
              </div>
              <div ref={listRef}>
                <ReviewList
                  draft={draft}
                  duplicates={duplicates}
                  onEdit={(update) =>
                    changeDraft((current) =>
                      resetChanged(current, update(current)),
                    )
                  }
                  onSelect={changeDraft}
                  onSort={changeDraft}
                  addingTo={addingTo}
                  onAddingToChange={setAddingTo}
                  disabled={sending}
                  openKey={openKey}
                  onOpenKeyChange={setOpenKey}
                  editingKey={editingKey}
                  onEditingKeyChange={setEditingKey}
                  onDraggingChange={(dragging) => {
                    onDraggingChange(dragging);
                    setFrozenDuplicates(dragging ? duplicates : null);
                  }}
                  onError={setError}
                  onDeleteGroup={(group, fromMenu) =>
                    setDeletingGroup({ group, fromMenu })
                  }
                />
              </div>
            </div>
          </div>

          <div className="shrink-0 border-t border-line px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] [[data-keyboard-fit]_&]:hidden">
            {error && (
              <p role="alert" className="mb-2 text-sm text-danger">
                {error}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <p role="status" className="text-sm text-muted">
                {selectedCount}件選択中
              </p>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={sending || selectedCount === 0}
                className="btn-primary"
              >
                {sending ? "作成中…" : "リストを作成"}
              </button>
            </div>
          </div>
        </div>
      </dialog>

      {/* 重ねる面は、この画面のダイアログの外に置く（中に置くと、その Esc が外側の取りやめとしても届く） */}
      {viewingPhoto && (
        <PhotoViewDialog
          photo={photo}
          onClose={() => setViewingPhoto(false)}
          onCropAgain={() => discard("crop")}
        />
      )}
      <ConfirmDialog
        key={`discard-${reopened}`}
        open={discarding !== null}
        title="読み取り結果の破棄"
        message="読み取った内容を破棄しますか？"
        confirmLabel="破棄する"
        cancelLabel="キャンセル"
        destructive
        onConfirm={() => {
          if (discarding) finishDiscard(discarding);
        }}
        onCancel={() => setDiscarding(null)}
      />
      {/* グループの削除の確認は、SC-07 と同じ（D-105・D-168） */}
      <ConfirmDialog
        open={deletingGroup !== null}
        title="グループの削除"
        message={
          deletingGroup
            ? groupDeleteMessage(
                deletingGroup.group.name,
                deletingGroup.group.items.length,
              )
            : ""
        }
        caution="※ 削除すると元に戻せません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        destructive
        onConfirm={() => {
          if (deletingGroup) {
            const { id } = deletingGroup.group;
            changeDraft((current) =>
              resetChanged(current, dropGroup(current, id, null)),
            );
          }
          setDeletingGroup(null);
        }}
        onCancel={() => {
          if (deletingGroup?.fromMenu)
            setOpenKey(groupKey(deletingGroup.group.id));
          setDeletingGroup(null);
        }}
      />
    </>
  );
}

// SC-22-12：登録できなかった理由。写真・直した内容は残し、自動では送り直さない
function createErrorMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  switch (failure.code) {
    case "list_limit_reached":
      return "リストは100件までです。";
    case "validation_error":
      return Object.values(failure.errors)[0]?.[0] ?? failure.message;
    default:
      return itemAdditionLimitMessage(failure) ?? NETWORK_ERROR_MESSAGE;
  }
}
