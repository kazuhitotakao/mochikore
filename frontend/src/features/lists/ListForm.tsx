"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FieldError } from "@/components/FieldError";
import { Icon } from "@/components/Icon";
import { LimitedInput, LimitedTextarea } from "@/components/LimitedInput";
import { SwitchIndicator } from "@/components/SwitchIndicator";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import {
  firstErrors,
  focusFirstError,
  trimLikeLaravel,
} from "@/features/auth/validation";
import { PhotoReadingFlow } from "@/features/photo-reading/PhotoReadingFlow";
import { clientApi } from "@/lib/api/client";
import { goBackTo } from "@/lib/backNavigation";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { Category, PackingList, PackingListDetail } from "@/types/api";
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  normalizeDescription,
  validateCategory,
  validateDescription,
  validateTitle,
} from "./validation";
import { ModeratedNotice } from "./PublishConfirmDialog";
import {
  pressedRecurring,
  recurringBase,
  supportsRecurringSetting,
} from "./recurring";

// 画面の上からの並び。C-04 で最初のエラーへカーソルを移すのに使う
const FIELDS = ["title", "category_id", "is_recurring", "description"] as const;

type EditableList = Pick<
  PackingListDetail,
  | "id"
  | "title"
  | "description"
  | "category"
  | "moderated_at"
  | "is_recurring"
  | "is_recurring_chosen"
>;

type Props = {
  categories: Category[];
  // 編集のときだけ渡す。ないときは新規作成
  list?: EditableList;
  // 編集のときの戻り先（SC-06-6）。SC-07 から開いたときはその内容（チェック済みの表示も引き継ぐ、D-94）、
  // 自分のリスト一覧（SC-05）から開いたときは一覧（D-120）。「←」と同じ行き先を画面から渡す
  returnHref?: string;
  // D-148：編集で保存できた内容（API-08・14・73）を知らせる。もう一度開いたとき、保存した内容から始めるため
  onSaved?: (saved: Partial<PackingListDetail>) => void;
  // D-309：写真の読み取りを使える人の新規作成で「写真から作成」（SC-06-11）を出す。編集では渡さない
  canReadPhoto?: boolean;
  // D-305：開発用の仮の読み取りか
  isFakeAi?: boolean;
};

// SC-06 リスト作成・編集。新規は API-06、編集は API-08
export function ListForm({
  categories,
  list,
  returnHref,
  onSaved,
  canReadPhoto = false,
  isFakeAi = false,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const [moderated, setModerated] = useState(Boolean(list?.moderated_at));
  const moderatedNoticeId = useId();
  const [title, setTitle] = useState(list?.title ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(
    list?.category.id ?? null,
  );
  const [description, setDescription] = useState(list?.description ?? "");
  // SC-06-10・D-286：「くり返し使うリスト」。この画面でスイッチを押して選んだ値。null は押していない（押して元の値へ戻したときも）。
  // 押していなければ送らず、選んでいないリスト（カテゴリーの初期設定に従う）を、選んだことにしない
  const [recurringChoice, setRecurringChoice] = useState<boolean | null>(null);
  const selectedCategory = categories.find(
    (category) => category.id === categoryId,
  );
  // 押していないときの向き。前に選んだ設定があればそれを保ち、なければ今選んでいるカテゴリーの初期設定に従う（買い物だけオン）
  const recurringDefault = recurringBase(list, selectedCategory);
  const recurring = recurringChoice ?? recurringDefault;
  // 画面が先に新しくなった間（Laravel がまだ設定を扱えない）は、スイッチを出さない
  const recurringSupported = supportsRecurringSetting(categories);
  const [submitting, setSubmitting] = useState(false);
  const fieldErrors = useFieldErrors(FIELDS);
  const focusRequested = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  const busy = submitting;
  // SC-22：写真から作成。途中で閉じても、この画面に入れた内容は残る（D-306）
  const [readingPhoto, setReadingPhoto] = useState(false);
  const photoEntrance = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!busy && focusRequested.current) {
      focusRequested.current = false;
      focusFirstError(fieldErrors.errors, FIELDS);
    }
  }, [busy, fieldErrors.errors]);

  function validateInputs(): boolean {
    // C-04：送信前に全項目を確かめる。最終的な判定は Laravel が行う
    const errors = {
      title: validateTitle(title),
      category_id: validateCategory(categoryId),
      description: validateDescription(description),
    };
    if (fieldErrors.hasAny(errors)) {
      focusRequested.current = true;
      fieldErrors.show(errors);
      return false;
    }
    return true;
  }

  function showError(error: unknown) {
    if (redirectIfAuthError(error)) return;

    // D-43：編集中に削除されていたら、読み直して「ページが見つかりません」にする
    if (error instanceof ApiError && error.status === 404) {
      router.refresh();
      return;
    }

    if (error instanceof ApiError && error.code === "list_moderated") {
      setModerated(true);
    }

    const serverErrors =
      error instanceof ApiError && error.code === "validation_error"
        ? firstErrors(error.errors, FIELDS)
        : {};

    if (fieldErrors.hasAny(serverErrors)) {
      focusRequested.current = true;
      fieldErrors.show(serverErrors);
    } else {
      setFormError(listErrorMessage(error));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    if (!validateInputs()) return;

    // API-08：変更する項目だけ送る（C-03）。Laravel が保存する形にそろえてから比べる
    const changes = list
      ? changedFields(list, {
          title,
          categoryId,
          description,
          recurringChoice,
        })
      : null;

    setSubmitting(true);
    // SC-06-6：編集で何も変えていなければ、送らずに開いた元へ戻る（SC-09 の「保存」と同じ。更新日時も変えない、D-24）。
    // 移動が終わるまで送信中のままにして、連打で二重に移動しない
    if (list && changes && Object.keys(changes).length === 0) {
      goBackTo(router, returnHref ?? `/lists/${list.id}`, "replace");
      return;
    }

    fieldErrors.reset();

    try {
      // 前後空白の削除・空欄→null・改行の統一は Laravel が行うので、入力のまま送る（D-92）
      const saved = list
        ? await clientApi<PackingList>(`/lists/${list.id}`, {
            method: "PATCH",
            body: changes,
          })
        : await clientApi<PackingList>("/lists", {
            method: "POST",
            body: {
              title,
              category_id: categoryId,
              description,
              // D-286：スイッチを押したときだけ送る（送らなければ、カテゴリーの初期設定に従うリストになる）
              ...(recurringChoice === null
                ? {}
                : { is_recurring: recurringChoice }),
            },
          });
      // 編集のときは、保存できた内容（API-08）を知らせる
      if (list) onSaved?.(saved);
      // SC-06-6：新規はそのリストの内容（SC-07）へ、編集は開いた元（D-120）へ。戻るでこの画面に戻らないよう置き換える。
      // 移動が終わるまで送信中のままにして、二重送信を防ぐ
      // D-146：開いた元へ戻るときは、手元の画面をすぐ出して裏で読み直す（保存した内容はそこで届く）
      goBackTo(
        router,
        list && returnHref ? returnHref : `/lists/${saved.id}`,
        "replace",
      );
    } catch (error) {
      showError(error);
      setSubmitting(false);
    }
  }

  return (
    <>
      {/* SC-06-11・D-306：公開リストへの入口（SC-05）と同じ形のカード */}
      {canReadPhoto && (
        <button
          ref={photoEntrance}
          type="button"
          disabled={busy}
          onClick={() => setReadingPhoto(true)}
          className="flex w-full items-center gap-3 card px-4 py-3 text-left press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Icon name="camera" />
          </span>
          <span className="min-w-0 flex-1 font-medium">写真から作成</span>
          <Icon name="chevron" className="size-5 -rotate-90 text-faint" />
        </button>
      )}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
        {formError && (
          <p role="alert" className="text-danger">
            {formError}
          </p>
        )}

        <div>
          <label htmlFor="title" className="mb-1 block font-bold">
            リスト名（必須）
          </label>
          <LimitedInput
            maxChars={TITLE_MAX_LENGTH}
            id="title"
            name="title"
            type="text"
            value={title}
            disabled={busy}
            aria-describedby="title-error"
            aria-invalid={Boolean(fieldErrors.errors.title)}
            onChange={(event) => {
              setTitle(event.target.value);
              fieldErrors.clear("title");
            }}
            className="field w-full"
          />
          <FieldError id="title-error" message={fieldErrors.errors.title} />
        </div>

        {/* SC-06-4：11種類から1つだけ選ぶ。名前の下に短い例を添える */}
        <fieldset
          id="category_id"
          disabled={busy}
          tabIndex={-1}
          aria-describedby="category_id-error"
          aria-invalid={Boolean(fieldErrors.errors.category_id)}
        >
          <legend className="font-bold">カテゴリー（必須）</legend>
          <div className="mt-2 flex flex-col gap-2">
            {categories.map((category) => (
              <label
                key={category.id}
                // 選んだものは枠の色だけでなく、薄い緑の背景と選択の丸でも示す
                className="card flex items-start gap-3 px-3 py-2.5 press has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:checked]:pressed:bg-press-soft"
              >
                <input
                  type="radio"
                  name="category_id"
                  value={category.id}
                  checked={categoryId === category.id}
                  onChange={() => {
                    setCategoryId(category.id);
                    fieldErrors.clear("category_id");
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="block">{category.name}</span>
                  <span className="block text-sm text-muted">
                    {category.example}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <FieldError
            id="category_id-error"
            message={fieldErrors.errors.category_id}
          />
        </fieldset>

        {/* SC-06-10・D-286（利用者の指示）：カテゴリーのすぐ下に、スイッチを1つだけ置く。選んだカテゴリーの初期設定
            （買い物だけオン）に合わせて向きが変わり、押して選んだ後はカテゴリーを変えても保つ */}
        {recurringSupported && (
          <div>
            <button
              type="button"
              id="is_recurring"
              role="switch"
              aria-checked={recurring}
              aria-describedby="is_recurring-help is_recurring-error"
              disabled={busy}
              onClick={() => {
                setRecurringChoice(
                  pressedRecurring(recurring, recurringDefault),
                );
                fieldErrors.clear("is_recurring");
              }}
              className="group flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
            >
              <span className="font-bold">くり返し使うリスト</span>
              <SwitchIndicator on={recurring} />
            </button>
            <p id="is_recurring-help" className="text-sm text-muted">
              チェックの履歴から、いつもの項目や、そろそろ必要な項目を提案します。
            </p>
            <FieldError
              id="is_recurring-error"
              message={fieldErrors.errors.is_recurring}
            />
          </div>
        )}

        <div>
          <label htmlFor="description" className="mb-1 block font-bold">
            説明文（任意）
          </label>
          <LimitedTextarea
            maxChars={DESCRIPTION_MAX_LENGTH}
            id="description"
            name="description"
            rows={4}
            value={description}
            disabled={busy}
            aria-describedby="description-error"
            aria-invalid={Boolean(fieldErrors.errors.description)}
            onChange={(event) => {
              setDescription(event.target.value);
              fieldErrors.clear("description");
            }}
            className="field w-full"
          />
          <FieldError
            id="description-error"
            message={fieldErrors.errors.description}
          />
        </div>

        {moderated && <ModeratedNotice id={moderatedNoticeId} />}

        <button type="submit" disabled={busy} className="btn-primary">
          保存
        </button>
      </form>

      {readingPhoto && (
        <PhotoReadingFlow
          title="写真から作成"
          entrance={photoEntrance}
          isFakeAi={isFakeAi}
          // SC-22-6：先に入れた内容を、確認画面の最初の値と登録に使う
          target={{
            kind: "new",
            input: {
              title,
              categoryId,
              description,
              recurringChoice,
              categories,
            },
          }}
          onClose={() => setReadingPhoto(false)}
        />
      )}
    </>
  );
}

/**
 * 編集で、最初の内容から変わった項目だけを、入力のままの値で返す。
 */
function changedFields(
  list: EditableList,
  current: {
    title: string;
    categoryId: number | null;
    description: string;
    recurringChoice: boolean | null;
  },
): Record<string, string | number | boolean | null> {
  const changes: Record<string, string | number | boolean | null> = {};

  if (trimLikeLaravel(current.title) !== list.title) {
    changes.title = current.title;
  }
  if (current.categoryId !== list.category.id) {
    changes.category_id = current.categoryId;
  }
  // 空欄は Laravel が null にするので、null と空文字を同じに扱う
  if (normalizeDescription(current.description) !== (list.description ?? "")) {
    changes.description = current.description;
  }
  // D-286：スイッチを押して選んだときだけ送る（押していない・押して元の向きへ戻したときは null で、送らない）
  if (current.recurringChoice !== null) {
    changes.is_recurring = current.recurringChoice;
  }

  return changes;
}

// 02_画面配置 SC-06-6：画面は code で文言を決める
function listErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;

  switch (error.code) {
    case "list_limit_reached":
      return "リストは100件までです。";
    case "list_moderated":
      return error.message;
    case "validation_error":
      // C-04：入力欄に結びつかないエラー（errors._form）はフォームの上に出す
      return error.errors._form?.[0] ?? error.message;
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}
