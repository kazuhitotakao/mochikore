"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { AppLink } from "@/components/AppLink";
import { CategoryPicker } from "@/components/CategoryPicker";
import { FieldError } from "@/components/FieldError";
import { Icon } from "@/components/Icon";
import { LimitedInput } from "@/components/LimitedInput";
import {
  firstErrors,
  focusFirstError,
  trimLikeLaravel,
} from "@/features/auth/validation";
import type { Category, PublicListIndex } from "@/types/api";
import {
  KEYWORD_MAX_LENGTH,
  publicListHref,
  publicListTagHref,
  validateKeyword,
  type PublicListSort,
} from "./publicSearch";
import { sameTag, tagLabel } from "./tags";

const FIELDS = ["keyword", "category_id"] as const;

// 利用者の指示：「検索」ボタンを置かず、入力を止めてからこの時間で探す（打つたびに Laravel へ送らないよう少し待つ）
const SEARCH_DELAY_MS = 400;

// 検索の条件から開く URL。D-81：「すべて」・空の検索語・1ページ目は URL から省き、探すたびに1ページ目へ戻す
function searchHref(
  keyword: string,
  categoryId: string,
  tag: string | null,
  sort: PublicListSort | null,
): string {
  const query = new URLSearchParams();
  if (trimLikeLaravel(keyword) !== "") query.set("keyword", keyword);
  if (categoryId !== "") query.set("category_id", categoryId);
  // D-82：絞り込んでいるタグは、キーワード・カテゴリーと一緒に使う
  if (tag !== null) query.set("tag", tag);
  if (sort) query.set("sort", sort);
  return publicListHref(query);
}

type Props = {
  categories: Category[];
  // D-207：カテゴリーごとの公開リストの件数。公開リストが少ないうちは null で、件数を出さない（Laravel が決める）
  categoryCounts: PublicListIndex["meta"]["category_counts"];
  initialKeyword: string;
  initialCategory: string;
  // D-117：検索し直しても、選んでいる並び順を保つ。選んでいなければ null で、並びは Laravel に任せる（D-208）
  chosenSort: PublicListSort | null;
  // D-82：絞り込んでいるタグ（URL の tag）と、「タグで探す」に出すおすすめ（API-15 の meta）
  selectedTag: string | null;
  suggestedTags: string[];
  // 開いている検索条件（URL のクエリ）。タグの札は、この条件のままタグだけを変える
  query: string;
  serverErrors: Record<string, string[]>;
  serverMessage: string | null;
};

export function PublicListSearch({
  categories,
  categoryCounts,
  initialKeyword,
  initialCategory,
  chosenSort,
  selectedTag,
  suggestedTags,
  query,
  serverErrors,
  serverMessage,
}: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [keyword, setKeyword] = useState(initialKeyword);
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [errors, setErrors] = useState(() => firstErrors(serverErrors, FIELDS));
  const [pending, startTransition] = useTransition();
  // 入力を止めたら探す言葉（null は探す予定がない）。日本語の変換中は、確定してから探す
  // （「りょこう」と打っている間に「見つかりませんでした。」が出ないように。SC-05 の検索と同じ考え方）
  const [typed, setTyped] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  // 自分で探した条件（URL のクエリ）。届いた画面がこのどれかなら、入力中の言葉を残す
  const [requested, setRequested] = useState<readonly string[]>([]);
  const [shown, setShown] = useState({
    query,
    errors: JSON.stringify(serverErrors),
  });

  // 戻る・タグの札・並び順・ページなど、ほかの操作で条件が変わったら、その条件を入力欄に出す。
  // 入力中に作り直すとキーボードが閉じるので、部品は作り直さずに値だけを入れ替える
  const errorsKey = JSON.stringify(serverErrors);
  if (shown.query !== query || shown.errors !== errorsKey) {
    setShown({ query, errors: errorsKey });
    if (shown.errors !== errorsKey)
      setErrors(firstErrors(serverErrors, FIELDS));
    if (shown.query !== query && !requested.includes(query)) {
      setKeyword(initialKeyword);
      setCategoryId(initialCategory);
      setTyped(null);
      setRequested([]);
    }
  }
  // D-207：件数は検索の言葉と合わせていない。言葉を入れている間は、選んだときに出る数と食い違うので出さない
  const counts =
    categoryCounts && trimLikeLaravel(keyword) === ""
      ? new Map(
          categoryCounts.map((entry) => [entry.category_id, entry.lists_count]),
        )
      : null;
  const total = counts
    ? [...counts.values()].reduce((sum, count) => sum + count, 0)
    : 0;
  const otherError = Object.entries(serverErrors).find(
    ([key]) => !FIELDS.some((field) => field === key),
  )?.[1][0];

  useEffect(() => {
    focusFirstError(firstErrors(serverErrors, FIELDS), FIELDS);
  }, [serverErrors]);

  // 探す。入力しながら探すので履歴は増やさず（戻るで1文字ずつ戻らないように）、画面の位置も変えない
  const search = useCallback(
    (nextKeyword: string, nextCategoryId: string) => {
      setTyped(null);
      if (validateKeyword(nextKeyword)) return;
      const href = searchHref(
        nextKeyword,
        nextCategoryId,
        selectedTag,
        chosenSort,
      );
      const nextQuery = new URLSearchParams(
        href.split("?")[1] ?? "",
      ).toString();
      setRequested((list) => [...list.slice(-9), nextQuery]);
      startTransition(() => router.replace(href, { scroll: false }));
    },
    [selectedTag, chosenSort, router],
  );

  useEffect(() => {
    if (typed === null || composing) return;
    const timer = setTimeout(() => search(typed, categoryId), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed, composing, categoryId, search]);

  function changeKeyword(next: string) {
    setKeyword(next);
    setTyped(next);
    setErrors((current) => ({ ...current, keyword: validateKeyword(next) }));
  }

  // Enter（スマホのキーボードの「検索」）は、待たずに探してキーボードを閉じる
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing) return;
    if (typed !== null) search(keyword, categoryId);
    input.current?.blur();
  }

  const current = new URLSearchParams(query);
  const otherTags = suggestedTags.filter(
    (name) => selectedTag === null || !sameTag(name, selectedTag),
  );

  return (
    <>
      <form
        role="search"
        aria-label="公開リスト"
        onSubmit={submit}
        noValidate
        className="flex flex-col gap-4"
      >
        {(serverMessage || otherError) && (
          <p role="alert" className="text-danger">
            {serverMessage ?? otherError}
          </p>
        )}
        <div>
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <label htmlFor="keyword" className="font-bold">
              リスト名・タグで探す
            </label>
            {/* 探している間（0.3秒を超えたときだけ）。前の結果を出したまま待つので、探していることを添える */}
            <span role="status" className="text-sm text-muted">
              {pending && <span className="loading-rows-late">検索中…</span>}
            </span>
          </div>
          <LimitedInput
            ref={input}
            maxChars={KEYWORD_MAX_LENGTH}
            id="keyword"
            type="search"
            enterKeyHint="search"
            value={keyword}
            aria-describedby="keyword-error"
            aria-invalid={Boolean(errors.keyword)}
            onChange={(event) => changeKeyword(event.target.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(event) => {
              setComposing(false);
              changeKeyword(event.currentTarget.value);
            }}
            className="field w-full"
          />
          <FieldError id="keyword-error" message={errors.keyword} />
        </div>
        <div>
          {/* SC-10-4：「すべて」と11種類。id は errors の項目名と同じにし、入力エラーのときにこの枠へカーソルを移す（C-04） */}
          <CategoryPicker
            id="category_id"
            label="カテゴリー"
            options={[
              {
                value: "",
                label: "すべて",
                note: counts ? `${total}件` : undefined,
              },
              // 通信失敗でも、送信前に選んでいたカテゴリーを失わないようにする（C-04）
              ...(categoryId !== "" &&
              !categories.some((entry) => String(entry.id) === categoryId)
                ? [{ value: categoryId, label: "選択中のカテゴリー" }]
                : []),
              ...categories.map((category) => ({
                value: String(category.id),
                label: category.name,
                note: counts ? `${counts.get(category.id) ?? 0}件` : undefined,
              })),
            ]}
            value={categoryId}
            describedBy="category_id-error"
            invalid={Boolean(errors.category_id)}
            onChange={(next) => {
              setCategoryId(next);
              setErrors((current) => ({ ...current, category_id: undefined }));
              // 選んだらすぐ探す。入力中の言葉もそのまま使う
              search(keyword, next);
            }}
          />
          <FieldError id="category_id-error" message={errors.category_id} />
        </div>
      </form>
      {/* D-82：おすすめのタグを押すと、そのタグで絞り込む（1つだけ）。絞り込んでいるタグは緑の札で先頭に出し、押すと外す */}
      {(selectedTag !== null || otherTags.length > 0) && (
        <div role="group" aria-labelledby="tag-search-label">
          <span id="tag-search-label" className="mb-1.5 block font-bold">
            タグで探す
          </span>
          <ul className="flex flex-wrap gap-2">
            {selectedTag !== null && (
              <li>
                <AppLink
                  href={publicListTagHref(current, null)}
                  prefetch={false}
                  aria-current="true"
                  aria-label={`「${tagLabel(selectedTag)}」の絞り込みを外す`}
                  className="tag-chip tap-target press-soft"
                >
                  {tagLabel(selectedTag)}
                  <Icon name="close" className="size-4" />
                </AppLink>
              </li>
            )}
            {otherTags.map((name) => (
              <li key={name}>
                <AppLink
                  href={publicListTagHref(current, name)}
                  prefetch={false}
                  className="tag-chip tap-target press-soft hover:border-brand"
                >
                  {tagLabel(name)}
                </AppLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
