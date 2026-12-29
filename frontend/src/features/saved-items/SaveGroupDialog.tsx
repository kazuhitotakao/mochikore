"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CategoryPicker } from "@/components/CategoryPicker";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { openModal } from "@/components/openModal";
import { FieldError } from "@/components/FieldError";
import { LimitedInput } from "@/components/LimitedInput";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import { firstErrors } from "@/features/auth/validation";
import {
  GROUP_NAME_MAX_LENGTH,
  validateSavedGroupName,
} from "@/features/grouping/validation";
import { validateCategory } from "@/features/lists/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { Category, PackingListItem, SavedGroup } from "@/types/api";
import { forgetSavedCandidates } from "./savedCandidates";

// 画面の上からの並び。Laravel の errors の項目名と同じにして、最初のエラーへカーソルを移す（C-04）
const FIELDS = ["name", "category_id"] as const;

// D-172：中の項目は1つのよく使うグループに200件まで（Laravel の SavedGroup::MAX_ITEMS と同じ）
const MAX_SAVED_GROUP_ITEMS = 200;
const TOO_MANY_ITEMS_MESSAGE = "1つのグループに保存できる項目は200件までです。";

type Props = {
  // 保存するグループ。名前の初期値に使う
  group: { name: string };
  // 中の項目の名前（保存した順。隠れているチェック済みも含む、D-172）
  items: Pick<PackingListItem, "name">[];
  categories: Category[];
  // カテゴリーの初期値はこのリストのカテゴリー（SC-07-17 と同じ）
  defaultCategoryId: number;
  onClose: () => void;
  onSaved: (savedGroup: SavedGroup) => void;
};

// SC-07-27「グループを保存」（API-40、F-28・D-172。D-270 で「よく使うグループに保存」から変えた）。項目の「お気に入りに保存」（SC-07-17）と同じ形で、
// グループ名とカテゴリーを確かめて、中の項目と一緒に保存する。同じ名前があれば確認せずに上書きする。
// 開くたびに作り直すので、親は開いている間だけ表示する
export function SaveGroupDialog({
  group,
  items,
  categories,
  defaultCategoryId,
  onClose,
  onSaved,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const redirectIfAuthError = useAuthErrorRedirect();
  const [name, setName] = useState(group.name);
  const [categoryId, setCategoryId] = useState<number | null>(
    defaultCategoryId,
  );
  const [submitting, setSubmitting] = useState(false);
  const fieldErrors = useFieldErrors(FIELDS);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    openModal(ref.current);
  }, []);

  // Esc・外枠を押したときは「キャンセル」と同じ。送信中は閉じない
  function closeIfIdle() {
    if (!submitting) onClose();
  }
  const backdrop = useBackdropDismiss(closeIfIdle);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    // C-04：送信前に全項目を確かめる。最終的な判定は Laravel が行う
    const errors = {
      name: validateSavedGroupName(name),
      category_id: validateCategory(categoryId),
    };
    if (fieldErrors.hasAny(errors)) {
      fieldErrors.show(errors);
      return;
    }
    // 入力欄では直せないので、フォームの上に出す
    if (items.length > MAX_SAVED_GROUP_ITEMS) {
      setFormError(TOO_MANY_ITEMS_MESSAGE);
      return;
    }

    setSubmitting(true);
    fieldErrors.reset();
    try {
      // 前後空白の削除は Laravel が行うので、入力のまま送る（D-92）
      const savedGroup = await clientApi<SavedGroup>("/saved-groups", {
        method: "POST",
        body: {
          name,
          category_id: categoryId,
          check_mode: "normal",
          items: items.map((item) => item.name),
        },
      });
      // D-176：「よく使う項目から追加」で覚えた候補は古くなったので捨てる
      forgetSavedCandidates();
      // 同じカテゴリーに同じ名前があったとき（200）も、上書きして保存できたものとして扱う（V-21・D-172）
      onSaved(savedGroup);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;

      const serverErrors =
        failure instanceof ApiError && failure.code === "validation_error"
          ? firstErrors(failure.errors, FIELDS)
          : {};
      if (fieldErrors.hasAny(serverErrors)) {
        fieldErrors.show(serverErrors);
      } else {
        setFormError(saveErrorMessage(failure));
      }
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="save-group-heading"
      onCancel={(event) => {
        event.preventDefault();
        closeIfIdle();
      }}
      {...backdrop}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50"
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id="save-group-heading" className="text-lg font-bold">
            グループを保存
          </h2>
          <DialogCloseButton onClick={onClose} disabled={submitting} />
        </div>

        {formError && (
          <p role="alert" className="text-danger">
            {formError}
          </p>
        )}

        <div>
          <label htmlFor="name" className="mb-1 block font-bold">
            グループ名
          </label>
          <LimitedInput
            maxChars={GROUP_NAME_MAX_LENGTH}
            id="name"
            type="text"
            value={name}
            aria-describedby="name-error"
            aria-invalid={Boolean(fieldErrors.errors.name)}
            onChange={(event) => {
              setName(event.target.value);
              fieldErrors.clear("name");
            }}
            className="field w-full"
          />
          <FieldError id="name-error" message={fieldErrors.errors.name} />
        </div>

        <div>
          {/* id は Laravel の errors の項目名と同じにし、入力エラーのときにこの枠へカーソルを移す（C-04） */}
          <CategoryPicker<number | null>
            id="category_id"
            label="カテゴリー"
            options={categories.map((category) => ({
              value: category.id,
              label: category.name,
            }))}
            value={categoryId}
            placeholder="選んでください"
            describedBy="category_id-error"
            invalid={Boolean(fieldErrors.errors.category_id)}
            onChange={(next) => {
              setCategoryId(next);
              fieldErrors.clear("category_id");
            }}
          />
          <FieldError
            id="category_id-error"
            message={fieldErrors.errors.category_id}
          />
        </div>

        <div className="mt-2 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn-outline"
          >
            キャンセル
          </button>
          <button type="submit" disabled={submitting} className="btn-primary">
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}

// 02_画面配置 SC-07-27・V-21：理由は code で見分ける（D-53）
function saveErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;

  switch (error.code) {
    case "saved_group_limit_reached":
      return "保存できるのは100件までです。";
    case "validation_error":
      // 中の項目（items）の違反は入力欄がないので、最初の1文をフォームの上に出す
      return Object.values(error.errors).flat()[0] ?? error.message;
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}
