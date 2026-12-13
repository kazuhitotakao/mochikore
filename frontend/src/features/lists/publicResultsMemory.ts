import { reviseRememberedValues } from "@/lib/pageReuse";
import type { PublishedListSummary } from "@/types/api";
import type { PublicListPage } from "./publicSearch";

// D-148：SC-10 の検索結果を、検索条件・ページごとに覚えるときのキーの頭（後ろに検索条件を付ける）。
// pageReuse は画面の部品（Client Component）だけで使うので、サーバーでも読む publicSearch.ts とは分ける
export const PUBLIC_RESULTS_MEMORY = "SC-10?";

/**
 * D-203：SC-11 でいいねを保存できたら、覚えた SC-10 の一覧にもその数を重ねる。
 * 「←」で戻った直後から、読み直しを待たずに新しい数を出すため
 */
export function rememberLikesInResults(
  publicListId: number,
  likesCount: number,
): void {
  reviseRememberedValues<PublicListPage>(PUBLIC_RESULTS_MEMORY, (page) => ({
    ...page,
    lists: page.lists.map((list) =>
      list.id === publicListId ? { ...list, likes_count: likesCount } : list,
    ),
  }));
}

// D-148：自分の公開リスト（SC-21）の一覧を覚えるキー。読む API（API-81）のパスと同じ
export const MY_PUBLIC_LISTS_API = "/me/public-lists";

/**
 * D-230：SC-11 で自分の公開リストを削除できたら、覚えた SC-10 の一覧と SC-21 の一覧から外す。
 * 「←」で戻った直後に、消したリストが読み直しまで残って見えないようにする
 */
export function forgetPublicListInMemory(publicListId: number): void {
  reviseRememberedValues<PublicListPage>(PUBLIC_RESULTS_MEMORY, (page) => ({
    ...page,
    lists: page.lists.filter((list) => list.id !== publicListId),
  }));
  reviseRememberedValues<{ lists: PublishedListSummary[] }>(
    MY_PUBLIC_LISTS_API,
    (value) => ({
      ...value,
      lists: value.lists.filter((list) => list.id !== publicListId),
    }),
  );
}
