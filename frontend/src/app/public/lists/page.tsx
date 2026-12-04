import { AppLink } from "@/components/AppLink";
import { RefreshWhenReused } from "@/components/RefreshWhenReused";
import { BackLink } from "@/components/BackLink";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { optionalUser } from "@/features/auth/optionalUser";
import { trimLikeLaravel } from "@/features/auth/validation";
import { PublicListSearch } from "@/features/lists/PublicListSearch";
import { PublicListSortLinks } from "@/features/lists/PublicListSortLinks";
import {
  currentPublicListSort,
  publicListDetailHref,
  publicListHref,
  publicListQuery,
} from "@/features/lists/publicSearch";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { serverApi } from "@/lib/api/server";
import type {
  Category,
  PaginatedResponse,
  PublicPackingListSummary,
} from "@/types/api";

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
      serverApi<PaginatedResponse<PublicPackingListSummary>>(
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

  const sort = currentPublicListSort(params.sort);

  return (
    <>
      <main className="flex flex-col gap-6 py-8">
        {/* D-148：手元に残した画面を使い回して出したときは、裏で読み直す */}
        <RefreshWhenReused renderId={crypto.randomUUID()} />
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
        <PublicListSearch
          key={
            query.toString() +
            JSON.stringify(serverErrors) +
            (failure?.code ?? "ok")
          }
          categories={categories}
          initialKeyword={keyword}
          initialCategory={category}
          sort={sort}
          serverErrors={serverErrors}
          serverMessage={serverMessage}
        />
        <PublicListSortLinks query={query} current={sort} />
        {result && !failure && (
          <>
            {result.data.length === 0 ? (
              <p>見つかりませんでした。</p>
            ) : (
              <ul aria-label="検索結果" className="flex flex-col gap-3">
                {result.data.map((list) => (
                  <li key={list.id}>
                    <AppLink
                      href={publicListDetailHref(list.id, query)}
                      prefetch={false}
                      className="card flex flex-col gap-1 px-4 py-3 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <h2 className="font-medium wrap-break-word">
                        {list.title}
                      </h2>
                      {list.description && (
                        <p className="line-clamp-2 text-sm text-muted">
                          {list.description}
                        </p>
                      )}
                      <p className="mt-1">
                        <span className="tag">{list.category.name}</span>
                      </p>
                    </AppLink>
                  </li>
                ))}
              </ul>
            )}
            <nav
              aria-label="ページ移動"
              className="flex items-center justify-between gap-3"
            >
              {result.meta.current_page > 1 ? (
                <AppLink
                  href={publicListHref(query, result.meta.current_page - 1)}
                  prefetch={false}
                  className="btn-outline px-4"
                >
                  前へ
                </AppLink>
              ) : (
                <span className="px-4 py-2 text-faint">前へ</span>
              )}
              <span className="text-sm text-muted">
                {result.meta.current_page} / {result.meta.last_page}ページ
              </span>
              {result.meta.current_page < result.meta.last_page ? (
                <AppLink
                  href={publicListHref(query, result.meta.current_page + 1)}
                  prefetch={false}
                  className="btn-outline px-4"
                >
                  次へ
                </AppLink>
              ) : (
                <span className="px-4 py-2 text-faint">次へ</span>
              )}
            </nav>
          </>
        )}
      </main>
    </>
  );
}
