import { BackLink } from "@/components/BackLink";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { optionalUser } from "@/features/auth/optionalUser";
import { trimLikeLaravel } from "@/features/auth/validation";
import { PublicListResults } from "@/features/lists/PublicListResults";
import { PublicListSearch } from "@/features/lists/PublicListSearch";
import { PublicListSortLinks } from "@/features/lists/PublicListSortLinks";
import {
  chosenPublicListSort,
  publicListQuery,
  toPublicListPage,
} from "@/features/lists/publicSearch";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { serverApi } from "@/lib/api/server";
import type { Category, PublicListIndex } from "@/types/api";

// D-154：上に残した「←」の行が、見出しが隠れたかを調べるための印
const PAGE_HEADING_ID = "public-lists-heading";

export default async function PublicListsPage(
  props: PageProps<"/public/lists">,
) {
  const params = await props.searchParams;
  const query = publicListQuery(params);
  // 本人の確認（API-04）を待ってから一覧を読むと、Laravel への往復が2回分かかるので、同時に始める。
  // カテゴリーと一覧の失敗は下で画面に出すので allSettled で受け、本人確認の失敗だけを今までどおり投げる
  const [user, [categoryRead, listRead]] = await Promise.all([
    optionalUser(),
    Promise.allSettled([
      serverApi<Category[]>("/categories"),
      serverApi<PublicListIndex>(
        `/public/lists${query.size ? `?${query}` : ""}`,
        { includePagination: true },
      ),
    ]),
  ]);
  const categories =
    categoryRead.status === "fulfilled" ? categoryRead.value : [];
  const result = listRead.status === "fulfilled" ? listRead.value : undefined;
  let failure: ApiError | undefined;

  for (const response of [categoryRead, listRead]) {
    if (response.status === "rejected") {
      if (!(response.reason instanceof ApiError)) throw response.reason;
      failure ??= response.reason;
    }
  }

  const serverErrors =
    failure?.code === "validation_error" ? failure.errors : {};
  const serverMessage =
    failure && failure.code !== "validation_error"
      ? NETWORK_ERROR_MESSAGE
      : null;
  const keyword = Array.isArray(params.keyword)
    ? (params.keyword.at(-1) ?? "")
    : (params.keyword ?? "");
  const rawCategory = Array.isArray(params.category_id)
    ? params.category_id.at(-1)
    : params.category_id;
  const selectedCategory = trimLikeLaravel(rawCategory ?? "");
  // D-81：APIには元のURLを渡す。不正なIDで開いた後は、入力欄の「すべて」で条件を解除できるようにする
  const category =
    categoryRead.status === "rejected" ||
    categories.some((entry) => String(entry.id) === selectedCategory)
      ? selectedCategory
      : "";

  const chosenSort = chosenPublicListSort(params.sort);
  // D-82：絞り込んでいるタグ。空なら絞り込まない（Laravel も空は null にする）
  const rawTag = Array.isArray(params.tag) ? params.tag.at(-1) : params.tag;
  const selectedTag = trimLikeLaravel(rawTag ?? "") || null;

  return (
    <>
      <main className="flex flex-col gap-6 py-8">
        {/* D-154（利用者の指示）：「←」の行はスクロールしても画面の上に残し、見出しが隠れたら行に見出しを出す。
            上に残ったときの上下の余白（8px）は、今までの位置を変えないよう負の余白と組にする */}
        <PinnedTopRow
          className="-mt-2 -mb-3 items-start py-2"
          back={<BackLink href={user ? "/lists" : "/"} />}
          heading={{ id: PAGE_HEADING_ID, title: "公開リスト" }}
        />
        <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
          公開リスト
        </h1>
        {/* 入力しながら探す（利用者の指示）ので、条件が変わっても作り直さない（作り直すと入力中のキーボードが閉じる）。
            ほかの操作で条件が変わったときは、部品の中で入力欄の値を入れ替える */}
        <PublicListSearch
          categories={categories}
          categoryCounts={result?.meta.category_counts ?? null}
          initialKeyword={keyword}
          initialCategory={category}
          chosenSort={chosenSort}
          selectedTag={selectedTag}
          suggestedTags={result?.meta.suggested_tags ?? []}
          query={query.toString()}
          serverErrors={serverErrors}
          serverMessage={serverMessage}
        />
        {/* D-208：選んでいないときは、Laravel が使った並び順を選んだ形で出す。一覧を読めなければ、URLで選んだものだけ */}
        <PublicListSortLinks
          query={query}
          current={result?.meta.sort ?? chosenSort}
        />
        {result && !failure && (
          <PublicListResults
            // D-148：手元に残した画面を使い回して出したときは、裏で検索結果だけを読み直す
            renderId={crypto.randomUUID()}
            search={query.toString()}
            page={toPublicListPage(result)}
          />
        )}
      </main>
    </>
  );
}
