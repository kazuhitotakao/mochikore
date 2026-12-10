import { reviseRememberedValues } from "@/lib/pageReuse";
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
