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
import { useRouter } from "next/navigation";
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
import {
  isNotFound,
  itemAdditionLimitMessage,
} from "@/features/lists/itemErrors";
import { groupKey } from "@/features/lists/PreviewList";
import { allItems, dropGroup } from "@/features/lists/previewDraft";
import { groupDeleteMessage } from "@/features/lists/SwipeDeleteRow";
import { waitForItemSaves } from "@/features/lists/itemSaveQueue";
import { flushUnsentChecks } from "@/features/lists/unsentChecks";
import { useRowEscape } from "@/features/lists/useRowEscape";
import {
  TITLE_MAX_LENGTH,
  validateCategory,
  validateTitle,
} from "@/features/lists/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type {
  BulkAddResult,
  Category,
  PackingList,
  PhotoReading,
} from "@/types/api";
import { PhotoViewDialog } from "./PhotoViewDialog";
import type { SentPhoto } from "./readingPhoto";
import {
  applyBulkAction,
  bulkActionOf,
  draftFromReading,
  isSameDraft,
  resetChanged,
  resetForList,
  toPayload,
  type BulkAction,
  type ReviewDraft,
  type ReviewGroup,
} from "./reviewDraft";
import { ReviewList, type AddingTo } from "./ReviewList";
import {
  planOf,
  reuseBody,
  type ReviewPlan,
  type TargetList,
} from "./reviewMarks";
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

/** 登録する先。新しいリスト（SC-06 から、API-100）か、今あるリスト（SC-08 から、API-101） */
export type RegisterTarget =
  | { kind: "new"; input: NewListInput }
  | {
      kind: "existing";
      // 確かめている間にほかのメンバーの変更が届いたら、新しいリストに替えて渡す（SC-22-8）。
      // 描くたびに印を付け直さないよう、変わっていない間は同じものを渡す
      list: TargetList;
      // 登録できた。返事が届かずに送り直して、もう登録されていたときは、どの並びも空（D-308）
      onAdded: (result: BulkAddResult) => void;
      // 登録しようとしたら、画面のリストが古かった（使う項目が消えていた）。呼ぶ側が読み直す
      onOutOfDate: () => void;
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
  target: RegisterTarget;
  // 「くわしく読む」で読み直せなかった理由（SC-22-12）
  readingError: string | null;
  // D-311：同じ写真を読み直し、この画面の中身を入れ替える。直した内容があれば、確かめてから呼ぶ。もう使ったときは null
  onReadInDetail: (() => void) | null;
  // 確かめた後（項目がなければ確かめずに）、開く前の画面へ戻る
  onClose: () => void;
  // 確かめた後、読み取る所の選択（SC-22-2）へ戻る
  onCropAgain: () => void;
  onCreated: (list: PackingList) => void;
  onAdded: (result: BulkAddResult) => void;
};

/**
 * SC-22-5〜12 確認画面（F-53、D-306）。読み取った項目を写真と見比べて直し、選んだものだけを1回で登録する。
 * 新しいリストとして作る（API-100）か、今あるリストへ足す（API-101）。違いは、上の欄・リストにある項目の印・送る所だけ。
 * 登録するまではこの画面の中だけの変更で、読み取った内容は useState だけに持つ（localStorage・Cache Storage・URL に入れない）。
 * 読み取った内容をなくさないよう、「×」・Esc・ブラウザの戻るでは破棄を確かめ、外枠では閉じない
 */
export function ReviewDialog({
  ref,
  photo,
  reading,
  target,
  readingError,
  onReadInDetail,
  onClose,
  onCropAgain,
  onCreated,
  onAdded,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const newList = target.kind === "new" ? target.input : null;
  const latestList = target.kind === "existing" ? target.list : null;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [title, setTitle] = useState(() =>
    newList && trimLikeLaravel(newList.title) !== ""
      ? newList.title
      : (reading.title ?? ""),
  );
  const [categoryId, setCategoryId] = useState(
    newList?.categoryId ?? reading.category_id,
  );
  // 行の印を付けるのに使っている、追加する先のリスト。新しいリストを作るときは null
  const [list, setList] = useState(latestList);
  const [draft, setDraft] = useState<ReviewDraft>(() =>
    draftFromReading(reading, list),
  );
  // 読み取ったときの中身。直した内容があるかを比べるのに使う（D-311）
  const [original, setOriginal] = useState({ title, categoryId, draft });
  // 「…」を開いている行・名前を直している行（PreviewList の itemKey・groupKey）と、項目を足す欄を開いている所
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [addingTo, setAddingTo] = useState<AddingTo | null>(null);
  // 行を動かしている間は、始めたときの印のままにする（途中で印が出入りすると、行の高さが変わって下の行がずれる）
  const [frozenPlan, setFrozenPlan] = useState<ReviewPlan | null>(null);
  const [viewingPhoto, setViewingPhoto] = useState(false);
  // 破棄を確かめている操作（閉じる・切り抜き直す）
  const [discarding, setDiscarding] = useState<"close" | "crop" | null>(null);
  // 「くわしく読む」で、直した内容が消えることを確かめている
  const [confirmingDetail, setConfirmingDetail] = useState(false);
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

  // SC-22-8：ほかのメンバーの変更が届いたら、印を付け直す。行を動かしている間と登録を送っている間は、終わるまで待つ
  if (latestList !== list && frozenPlan === null && !sending) {
    setList(latestList);
    setDraft(resetForList(draft, list, latestList));
    setOriginal({
      ...original,
      draft: resetForList(original.draft, list, latestList),
    });
  }

  // 1つも読み取れずに「自分で入力する」で開いたときは、見比べる項目がないので出さない
  const hasUnread = reading.result === "ok" && reading.has_unread;
  const plan = frozenPlan ?? planOf(draft, list);
  const items = allItems(draft);
  const selectedCount = items.filter((item) => item.selected).length;
  const bulkAction = bulkActionOf(draft, plan.marks);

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

  // D-311：読み直すと中身が入れ替わるので、直した内容があれば確かめる
  function readInDetail() {
    const isEdited =
      title !== original.title ||
      categoryId !== original.categoryId ||
      !isSameDraft(draft, original.draft) ||
      hasTypedText();
    if (isEdited) setConfirmingDetail(true);
    else onReadInDetail?.();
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
      if (discarding || deletingGroup || confirmingDetail) {
        setDiscarding(null);
        setConfirmingDetail(false);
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
    if (target.kind === "new") await createList(target.input);
    else await addToList(target);
  }

  async function createList(input: NewListInput) {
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
          description: input.description,
          // D-286：スイッチを押したときだけ送る（送らなければ、カテゴリーの初期設定に従うリストになる）
          ...(input.recurringChoice === null
            ? {}
            : { is_recurring: input.recurringChoice }),
          ...toPayload(draft, plan),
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
      else setError(registerErrorMessage(failure));
    }
  }

  async function addToList({
    list: { id: listId },
    onOutOfDate,
  }: Extract<RegisterTarget, { kind: "existing" }>) {
    setSending(true);
    try {
      // D-146・D-302：付けたばかりのチェックを送り終えてから使う（後から届いて付け直さないように。「選んで追加」と同じ）
      if (plan.reuses.size > 0) {
        flushUnsentChecks(listId);
        await waitForItemSaves(listId);
      }
      const added = toPayload(draft, plan);
      const reused = reuseBody(plan);
      // 付けたばかりのチェックが保存できず、画面でも外れた項目だけを選んでいた。印が付け直されるのを見てもらう
      if (
        added.items.length === 0 &&
        added.groups.length === 0 &&
        reused.item_ids.length === 0
      ) {
        setSending(false);
        return;
      }
      const result = await clientApi<BulkAddResult>(
        `/lists/${listId}/items/from-photo`,
        {
          method: "POST",
          body: {
            reading_id: reading.reading_id,
            ...added,
            ...(reused.item_ids.length > 0 && reused),
          },
        },
      );
      onAdded(result);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      setSending(false);
      // リストが消えた・メンバーから外された。読み直すと「ページが見つかりません」になる（D-43）
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      setError(registerErrorMessage(failure));
      // 使う項目が先に消されていた。読み直した内容で印が付け直される
      if (failure instanceof ApiError && failure.errors.item_ids) onOutOfDate();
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
              {(onReadInDetail ||
                readingError ||
                hasUnread ||
                reading.truncated) && (
                <div className="mb-4 space-y-1 text-sm">
                  {readingError && (
                    <p role="alert" className="text-danger">
                      {readingError}
                    </p>
                  )}
                  {(onReadInDetail || hasUnread) && (
                    // 幅320などで文とボタンが1行に入らなければ、ボタンを次の行へ送る（文を細かく折らない）
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      {hasUnread ? (
                        <p className="grow basis-49">
                          <span className="inline-block">
                            読めないところがありました。
                          </span>
                          <span className="inline-block">
                            写真と見比べてください。
                          </span>
                        </p>
                      ) : (
                        <p className="text-muted">うまく読めていないときは</p>
                      )}
                      {onReadInDetail && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={readInDetail}
                          className="tap-target shrink-0 btn-outline btn-sm"
                        >
                          くわしく読む
                        </button>
                      )}
                    </div>
                  )}
                  {reading.truncated && (
                    <p>項目が多いため、一部だけを出しています。</p>
                  )}
                </div>
              )}

              {list && (
                <p className="flex items-baseline gap-4">
                  <span className="shrink-0 text-muted">追加先</span>
                  <span className="min-w-0 font-bold wrap-break-word">
                    {list.title}
                  </span>
                </p>
              )}
              {newList && (
                <>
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
                      options={newList.categories.map(({ id, name }) => ({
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
                </>
              )}

              {/* まとめて選ぶボタンがあってもなくても、下の一覧の位置を変えない */}
              <div className="mt-5 mb-2 flex min-h-8 items-center justify-between gap-3">
                <h3 className="font-bold">追加する項目</h3>
                {bulkAction !== null && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      changeDraft((current) =>
                        applyBulkAction(current, bulkAction, plan.marks),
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
                  list={list}
                  plan={plan}
                  onEdit={(update) =>
                    changeDraft((current) =>
                      resetChanged(current, update(current), list),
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
                    setFrozenPlan(dragging ? plan : null);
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
                {newList
                  ? sending
                    ? "作成中…"
                    : "リストを作成"
                  : sending
                    ? "追加中…"
                    : "追加"}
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
      <ConfirmDialog
        open={confirmingDetail}
        title="くわしく読む"
        message="写真をもう一度読み取りますか？"
        caution="※ 直した内容は消えます。"
        confirmLabel="くわしく読む"
        cancelLabel="キャンセル"
        onConfirm={() => {
          setConfirmingDetail(false);
          onReadInDetail?.();
        }}
        onCancel={() => setConfirmingDetail(false)}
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
              resetChanged(current, dropGroup(current, id, null), list),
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
function registerErrorMessage(failure: unknown): string {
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
