"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FieldError } from "@/components/FieldError";
import { LimitedInput, LimitedTextarea } from "@/components/LimitedInput";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { useFieldErrors } from "@/features/auth/useFieldErrors";
import {
  firstErrors,
  focusFirstError,
  trimLikeLaravel,
} from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { Icon } from "@/components/Icon";
import type { Category, PackingList, PackingListDetail } from "@/types/api";
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  descriptionLength,
  normalizeDescription,
  titleLength,
  validateCategory,
  validateDescription,
  validateTitle,
} from "./validation";
import {
  type BeforePublishResult,
  useVisibilityToggle,
} from "./useVisibilityToggle";
import {
  publicContentLabel,
  REFRESHED_NOTICE,
  visibilityChangedNotice,
  visibilityErrorMessage,
} from "./visibility";
import {
  ModeratedNotice,
  PublishConfirmDialog,
  RefreshConfirmDialog,
  VisibilitySwitch,
} from "./VisibilitySwitch";

// 画面の上からの並び。C-04 で最初のエラーへカーソルを移すのに使う
const FIELDS = ["title", "category_id", "description"] as const;

// D-136：公開中なら、公開内容を保存した日時（public_updated_at）も使う
type EditableList = Pick<
  PackingListDetail,
  | "id"
  | "title"
  | "description"
  | "category"
  | "is_public"
  | "moderated_at"
  | "public_updated_at"
>;

type Props = {
  categories: Category[];
  // 編集のときだけ渡す。ないときは新規作成
  list?: EditableList;
  // 編集のときの戻り先（SC-06-6）。SC-07 から開いたときはその内容（チェック済みの表示も引き継ぐ、D-94）、
  // 自分のリスト一覧（SC-05）から開いたときは一覧（D-120）。「←」と同じ行き先を画面から渡す
  returnHref?: string;
  // D-119：共同編集中（メンバーがいる・招待リンクがある）のリストは公開できない
  collaborative?: boolean;
};

// SC-06 リスト作成・編集。新規は API-06、編集は API-08
export function ListForm({
  categories,
  list,
  returnHref,
  collaborative = false,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  // D-85：入力の保存後に公開できなかった場合も、次の送信は保存済みの内容と比較する
  const [savedList, setSavedList] = useState(list);
  const [moderated, setModerated] = useState(Boolean(list?.moderated_at));
  const moderatedNoticeId = useId();
  const collaborativeNoticeId = useId();
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState(list?.title ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(
    list?.category.id ?? null,
  );
  const [description, setDescription] = useState(list?.description ?? "");
  const [submitting, setSubmitting] = useState(false);
  const fieldErrors = useFieldErrors(FIELDS);
  const focusRequested = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  // SC-06-7・9：公開の切り替えは SC-07 と共通の処理を使う（D-73）。公開する前に未保存の入力を保存する（D-85）
  const visibility = useVisibilityToggle({
    listId: savedList?.id ?? 0,
    isPublic: savedList?.is_public ?? false,
    blocked: submitting,
    beforePublish: savePendingChanges,
    onStart: () => {
      setFormError(null);
      setNotice(null);
    },
    onChanged: (result) => {
      setSavedList((current) => current && { ...current, ...result });
      setNotice(visibilityChangedNotice(result.is_public));
    },
    onRefreshed: (result) => {
      setSavedList((current) => current && { ...current, ...result });
      setNotice(REFRESHED_NOTICE);
    },
    onModerated: () => {
      setModerated(true);
      setSavedList(
        (current) =>
          current && { ...current, is_public: false, public_updated_at: null },
      );
    },
  });
  // 保存中・公開の切り替え中は、入力も保存ボタンも止める
  const busy = submitting || visibility.sending;

  useEffect(() => {
    // C-04：確認が閉じ、送信中の無効化が解けてから、入力欄へフォーカスする
    if (
      !busy &&
      !visibility.confirming &&
      !visibility.refreshConfirming &&
      focusRequested.current
    ) {
      focusRequested.current = false;
      focusFirstError(fieldErrors.errors, FIELDS);
    }
  }, [
    busy,
    visibility.confirming,
    visibility.refreshConfirming,
    fieldErrors.errors,
  ]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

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

  function showError(error: unknown, prefix = "") {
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
      setFormError(prefix + listErrorMessage(error));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError(null);
    setNotice(null);
    if (!validateInputs()) return;

    // API-08：変更する項目だけ送る（C-03）。Laravel が保存する形にそろえてから比べる
    const changes = savedList
      ? changedFields(savedList, { title, categoryId, description })
      : null;

    setSubmitting(true);
    // SC-06-6：編集で何も変えていなければ、送らずに開いた元へ戻る（SC-09 の「保存」と同じ。更新日時も変えない、D-24）。
    // 移動が終わるまで送信中のままにして、連打で二重に移動しない
    if (savedList && changes && Object.keys(changes).length === 0) {
      router.replace(returnHref ?? `/lists/${savedList.id}`);
      return;
    }

    fieldErrors.reset();

    try {
      // 前後空白の削除・空欄→null・改行の統一は Laravel が行うので、入力のまま送る（D-92）
      const saved = savedList
        ? await clientApi<PackingList>(`/lists/${savedList.id}`, {
            method: "PATCH",
            body: changes,
          })
        : await clientApi<PackingList>("/lists", {
            method: "POST",
            body: { title, category_id: categoryId, description },
          });
      // SC-06-6：新規はそのリストの内容（SC-07）へ、編集は開いた元（D-120）へ。戻るでこの画面に戻らないよう置き換える。
      // 移動が終わるまで送信中のままにして、二重送信を防ぐ
      router.replace(
        savedList && returnHref ? returnHref : `/lists/${saved.id}`,
      );
    } catch (error) {
      showError(error);
      setSubmitting(false);
    }
  }

  // D-85：公開の確認で「公開する」を押したとき、API-14 の前に未保存の入力を API-08 で保存する。
  // 非公開への切り替えでは呼ばない（編集中の入力が不正でもすぐに非公開にし、入力は画面に残す）
  async function savePendingChanges(): Promise<BeforePublishResult> {
    if (!savedList) return { proceed: false };
    // 入力が正しくなければ公開しない。確認を閉じてから、最初のエラーの欄へカーソルを移す（C-04）
    if (!validateInputs()) return { proceed: false };

    const changes = changedFields(savedList, {
      title,
      categoryId,
      description,
    });
    if (Object.keys(changes).length === 0) {
      return { proceed: true, saved: false };
    }

    try {
      const saved = await clientApi<PackingList>(`/lists/${savedList.id}`, {
        method: "PATCH",
        body: changes,
      });
      // API-08 は公開内容の日付を返さないので、前の値を残す（D-136：入力を保存しても公開内容は変わらない）
      setSavedList((current) => ({
        ...saved,
        public_updated_at: current?.public_updated_at ?? null,
      }));
      return { proceed: true, saved: true };
    } catch (error) {
      if (redirectIfAuthError(error)) return { proceed: false };
      if (error instanceof ApiError && error.status === 404) {
        router.refresh();
        return { proceed: false };
      }
      // 入力欄のエラーは確認を閉じて欄の下に出す。それ以外（通信の失敗など）は確認の中に出す
      const serverErrors =
        error instanceof ApiError && error.code === "validation_error"
          ? firstErrors(error.errors, FIELDS)
          : {};
      if (fieldErrors.hasAny(serverErrors)) {
        focusRequested.current = true;
        fieldErrors.show(serverErrors);
        return { proceed: false };
      }
      return { proceed: false, error: listErrorMessage(error) };
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {formError && (
        <p role="alert" className="text-danger">
          {formError}
        </p>
      )}

      {/* D-143：上限を超える文字は入らない。入力中だけ文字数（1/100 の形）を出す（group/field） */}
      <div className="group/field">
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
          aria-describedby="title-count title-error"
          aria-invalid={Boolean(fieldErrors.errors.title)}
          onChange={(event) => {
            setTitle(event.target.value);
            fieldErrors.clear("title");
          }}
          className="field w-full"
        />
        <RemainingCount
          id="title-count"
          max={TITLE_MAX_LENGTH}
          length={titleLength(title)}
          className="invisible group-focus-within/field:visible"
        />
        <FieldError id="title-error" message={fieldErrors.errors.title} />
      </div>

      {/* SC-06-4：10種類から1つだけ選ぶ。名前の下に短い例を添える */}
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
              className="card flex items-start gap-3 px-3 py-2.5 has-[:checked]:border-brand has-[:checked]:bg-brand-soft"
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

      <div className="group/field">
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
          aria-describedby="description-count description-error"
          aria-invalid={Boolean(fieldErrors.errors.description)}
          onChange={(event) => {
            setDescription(event.target.value);
            fieldErrors.clear("description");
          }}
          className="field w-full"
        />
        <RemainingCount
          id="description-count"
          max={DESCRIPTION_MAX_LENGTH}
          length={descriptionLength(description)}
          className="invisible group-focus-within/field:visible"
        />
        <FieldError
          id="description-error"
          message={fieldErrors.errors.description}
        />
      </div>

      {savedList && (
        <section aria-label="公開設定" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span>公開設定：{savedList.is_public ? "公開" : "非公開"}</span>
            {/* SC-06-7（利用者の指示）：オン・オフのスイッチ。オンが公開。SC-07 の見出しと同じ部品・同じ動き（D-73）。
                公開にするときだけ確認し、非公開に戻すときはすぐ切り替える（D-42・D-85） */}
            <VisibilitySwitch
              isPublic={savedList.is_public}
              disabled={busy || moderated || collaborative}
              describedBy={
                moderated
                  ? moderatedNoticeId
                  : collaborative
                    ? collaborativeNoticeId
                    : undefined
              }
              onToggle={visibility.toggle}
            />
          </div>
          {/* D-136：公開しているのは公開した時点の内容。いつの内容かを出し、今の内容（未保存の入力は先に保存）で置き換えられる */}
          {savedList.is_public && savedList.public_updated_at && (
            <div className="flex items-center justify-between gap-3">
              <span suppressHydrationWarning className="text-sm text-muted">
                {publicContentLabel(savedList.public_updated_at)}を公開中
              </span>
              <button
                type="button"
                disabled={busy || moderated || collaborative}
                onClick={visibility.requestRefresh}
                className="btn-outline btn-sm tap-target shrink-0 gap-1.5"
              >
                <Icon name="refresh" className="size-4" />
                公開内容を更新
              </button>
            </div>
          )}
          {/* 非公開にできなかった理由はスイッチの下に出す。公開の失敗は確認の中に出す */}
          {visibility.error && (
            <p role="alert" className="text-sm text-danger">
              {visibility.error}
            </p>
          )}
          {moderated && <ModeratedNotice id={moderatedNoticeId} />}
          {/* D-119：押せない理由を文字でも伝える */}
          {collaborative && !moderated && (
            <p id={collaborativeNoticeId} className="text-sm text-muted">
              共同編集中のリストは公開できません。
            </p>
          )}
          {/* 利用者の指示：保存ボタンに重ならないよう、公開設定の下に通知の場所を確保する */}
          <p role="status" className="min-h-6 text-sm">
            {notice}
          </p>
        </section>
      )}

      <button type="submit" disabled={busy} className="btn-primary">
        保存
      </button>
      <PublishConfirmDialog visibility={visibility} />
      <RefreshConfirmDialog visibility={visibility} />
    </form>
  );
}

// SC-06-3・5：入力した文字数。入力欄の maxLength は UTF-16 で数えて絵文字を多く数えるので使わない（C-01）。
// SC-05-6 の複製の名前（D-116）など、文字数の上限がある欄で同じものを使う。
// D-143（利用者の指示）：欄の右下に小さめの文字で「入力した文字数/上限」（1/100 など）を出し、入力のたびに変える。
// ふだんは灰色、上限に達したら赤。入力中（カーソルがある間）だけ見せるよう、呼び出し側が入力欄を group/field で包み、
// className に invisible group-focus-within/field:visible を渡す。場所はいつも空けておき、カーソルが外れたときに
// 下のボタンがずれて押せなくなるのを防ぐ（いつも出すときは className を省く）
export function RemainingCount({
  id,
  max,
  length,
  className = "",
}: {
  id: string;
  max: number;
  length: number;
  className?: string;
}) {
  return (
    <p
      id={id}
      className={`mt-1 text-right text-xs tabular-nums ${length >= max ? "text-danger" : "text-muted"} ${className}`}
    >
      <span className="sr-only">文字数</span>
      {length}/{max}
    </p>
  );
}

/**
 * 編集で、最初の内容から変わった項目だけを、入力のままの値で返す。
 */
function changedFields(
  list: EditableList,
  current: { title: string; categoryId: number | null; description: string },
): Record<string, string | number | null> {
  const changes: Record<string, string | number | null> = {};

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

  return changes;
}

// 02_画面配置 SC-06-6：画面は code で文言を決める
function listErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;

  switch (error.code) {
    case "list_limit_reached":
      return "リストは100件までです。";
    case "list_has_no_items":
    case "list_moderated":
      return visibilityErrorMessage(error);
    case "validation_error":
      // C-04：入力欄に結びつかないエラー（errors._form）はフォームの上に出す
      return (
        error.errors._form?.[0] ?? error.errors.is_public?.[0] ?? error.message
      );
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}
