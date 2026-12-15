import { useEffect, useState } from "react";
import type { PackingListSummary } from "@/types/api";

// D-206（利用者が案から選んだ）：リストが少ない人の画面は今までどおりにし、この件数から検索を出す
const SEARCH_MIN_LISTS = 10;

// 絞り込みに使う項目。自分のリスト（API-05）と自分の公開リスト（API-81）のどちらも持っている
type SearchableList = Pick<PackingListSummary, "id" | "title" | "category">;

type ListCategory = SearchableList["category"];

// 検索を置く画面：自分のリスト一覧（SC-05）と自分の公開リスト（SC-21、D-210）
type SearchScreen = "own" | "published";

// D-206：画面ごとに、最後に使っていた検索の言葉・カテゴリーと、そのとき一覧にあったリスト。リストを開いて「←」で戻っても絞り込みを残す。
// メモリだけに持ち、アプリを閉じる・ログアウトすると忘れる（名前を端末に残さない、D-182 と同じ）
const lastSearches = new Map<
  SearchScreen,
  {
    keyword: string;
    categoryId: number | null;
    listIds: ReadonlySet<number>;
  }
>();

/**
 * D-210：リストを公開したら、自分の公開リスト（SC-21）の絞り込みを外す。使い回した画面は公開する前の一覧から始まり、
 * 増えたことが分からないので、新しい公開リストが絞り込みに隠れてしまうため。
 */
export function forgetPublishedSearch(): void {
  lastSearches.delete("published");
}

/**
 * 検索で比べる形。ひらがな・カタカナ、全角・半角、大文字・小文字の違いをなくす。
 */
function searchKey(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0x60),
    )
    .trim();
}

function matching<T extends SearchableList>(
  lists: T[],
  keyword: string,
  categoryId: number | null,
): T[] {
  const key = searchKey(keyword);
  return lists.filter(
    (list) =>
      (categoryId === null || list.category.id === categoryId) &&
      searchKey(list.title).includes(key),
  );
}

// 一覧にあるリストのカテゴリーだけを、決まった順（D-69。登録した順）で返す。選んでも0件になるものは出さない
function categoriesOf(lists: SearchableList[]): ListCategory[] {
  const byId = new Map(lists.map((list) => [list.category.id, list.category]));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * D-206・D-210・F-43：自分のリスト一覧（SC-05）・自分の公開リスト（SC-21）を、リスト名とカテゴリーで絞り込む。
 * 一覧は全件が画面に届いている（API-05 は多くて200件、API-81 は100件）ので、Laravel に送らず画面だけで絞り込む。
 */
export function useOwnListSearch<T extends SearchableList>(
  lists: T[],
  screen: SearchScreen,
  // D-238：検索欄を出す件数と、前に見ていた後でリストが増えたかは、一覧から非表示にしたリストも含めて数える
  // （隠しただけで検索欄が消えたり、戻しただけで絞り込みが外れたりしないように）。絞り込むのは lists だけ
  allLists: readonly SearchableList[] = lists,
) {
  const [initial] = useState(() => {
    const lastSearch = lastSearches.get(screen);
    // 前に見ていた後でリストが増えていたら（作った・コピーした・参加した・公開した）、新しいリストが隠れないよう全件から始める
    const restored =
      lastSearch && allLists.every((list) => lastSearch.listIds.has(list.id))
        ? lastSearch
        : null;
    return {
      keyword: restored?.keyword ?? "",
      categoryId: restored?.categoryId ?? null,
    };
  });
  const [keyword, setKeyword] = useState(initial.keyword);
  // 日本語の変換中は、確定する前の言葉でも合うリストがあれば絞り込む。合うものがなければ、確定するまで前の結果のままにする
  // （「りょこう」と打っている間に、「旅行」のリストが消えて「見つかりませんでした。」が出ないように）
  const [composing, setComposing] = useState(false);
  const [settledKeyword, setSettledKeyword] = useState(initial.keyword);
  const [chosenCategoryId, setChosenCategoryId] = useState(initial.categoryId);

  const categories = categoriesOf(lists);
  // 選んでいたカテゴリーのリストがなくなったら（削除した・カテゴリーを変えた）、「すべて」に戻す
  const category =
    categories.find((entry) => entry.id === chosenCategoryId) ?? null;
  const categoryId = category?.id ?? null;
  const usedKeyword =
    composing && matching(lists, keyword, categoryId).length === 0
      ? settledKeyword
      : keyword;
  // 言葉だけで絞り込んだリスト。カテゴリーの件数は、選んだときに出る数と合うよう、ここから数える
  const named = matching(lists, usedKeyword, null);
  const inCategory = (id: number) =>
    named.filter((list) => list.category.id === id);
  const results = categoryId === null ? named : inCategory(categoryId);
  const active = categoryId !== null || searchKey(usedKeyword) !== "";

  useEffect(() => {
    lastSearches.set(screen, {
      keyword,
      categoryId,
      listIds: new Set(allLists.map((list) => list.id)),
    });
  }, [screen, keyword, categoryId, allLists]);

  return {
    // 絞り込んでいる間に10件を下回っても、解除できるよう出しておく
    available: allLists.length >= SEARCH_MIN_LISTS || active,
    active,
    results,
    keyword,
    category,
    // 「すべて」を選んだときの件数
    totalCount: named.length,
    categories: categories.map((entry) => ({
      ...entry,
      count: inCategory(entry.id).length,
    })),
    changeKeyword(next: string) {
      setKeyword(next);
      if (!composing) setSettledKeyword(next);
    },
    startComposing() {
      setComposing(true);
    },
    finishComposing(next: string) {
      setComposing(false);
      setKeyword(next);
      setSettledKeyword(next);
    },
    changeCategory: setChosenCategoryId,
  };
}

/**
 * D-206（利用者の指示）：絞り込んだカードを動かしたときの、全部のリストの並び。見えているリスト（reordered）どうしの順番だけを
 * 入れ替え、隠れているリストの位置は変えない。絞り込んでいないときは reordered がそのまま全部の並びになる。
 */
export function placeReordered(
  lists: PackingListSummary[],
  reordered: PackingListSummary[],
): PackingListSummary[] {
  const moved = new Set(reordered.map((list) => list.id));
  let next = 0;
  return lists.map((list) => (moved.has(list.id) ? reordered[next++] : list));
}

export type OwnListSearch = ReturnType<typeof useOwnListSearch<SearchableList>>;
