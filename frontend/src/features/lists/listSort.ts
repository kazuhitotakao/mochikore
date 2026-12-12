import type { ListSort } from "@/types/api";

// D-170・D-171：自分のリスト一覧（SC-05）のリストとまとめ表示の並び順の名前。並び順のボタンと読み上げに使う
export const LIST_SORT_LABELS: Record<ListSort, string> = {
  updated_newest: "更新日が新しい順",
  updated_oldest: "更新日が古い順",
  created_newest: "作成日が新しい順",
  created_oldest: "作成日が古い順",
  custom: "手動で並べ替え",
};

// D-170・D-171：並び順で並べるカード（自分のリスト・まとめ表示）に共通の項目
export type SortableCard = {
  id: number;
  updated_at: string;
  created_at: string;
  sort_order: number | null;
  // D-218：ピン留めしたリスト。まとめ表示のカードにはない（ピン留めできない）
  is_pinned?: boolean;
};

// 日時はどれも API の同じ形の UTC の文字列（D-55）なので、文字のまま比べられる
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function newestFirst(a: SortableCard, b: SortableCard): number {
  return compareText(b.updated_at, a.updated_at) || b.id - a.id;
}

const COMPARE: Record<ListSort, (a: SortableCard, b: SortableCard) => number> =
  {
    // D-24：同じ日時なら新しく作った順。古い順はその逆
    updated_newest: newestFirst,
    updated_oldest: (a, b) =>
      compareText(a.updated_at, b.updated_at) || a.id - b.id,
    created_newest: (a, b) =>
      compareText(b.created_at, a.created_at) || b.id - a.id,
    created_oldest: (a, b) =>
      compareText(a.created_at, b.created_at) || a.id - b.id,
    // まだ並べていないもの（sort_order が null）を上に、更新が新しい順で出す。並べたものは位置の順
    custom: (a, b) => {
      if (a.sort_order === null || b.sort_order === null) {
        if (a.sort_order !== b.sort_order)
          return a.sort_order === null ? -1 : 1;
        return newestFirst(a, b);
      }
      return a.sort_order - b.sort_order || newestFirst(a, b);
    },
  };

/**
 * D-170・D-171：API-05・65（Laravel の PackingList::inIndexOrder・CombinedView::inIndexOrder）と同じ決まりで並べる。
 * 並び順を切り替えた瞬間に、保存を待たずに画面だけで並べ直すために使う。
 * D-218：ピン留めしたリストは、並び順にかかわらず先頭にまとめる（ピン留めどうし・ほかどうしは並び順のまま）。
 */
export function sortLists<T extends SortableCard>(
  lists: T[],
  sort: ListSort,
): T[] {
  const compare = COMPARE[sort];
  return [...lists].sort(
    (a, b) =>
      Number(b.is_pinned ?? false) - Number(a.is_pinned ?? false) ||
      compare(a, b),
  );
}

/**
 * 並べた順のとおりに位置（0, 1, 2…）を付け直す。並べ替えた後と、手動で並べ替えへ切り替えた後に使う。
 */
export function withPositions<T extends SortableCard>(ordered: T[]): T[] {
  return ordered.map((list, index) =>
    list.sort_order === index ? list : { ...list, sort_order: index },
  );
}

/**
 * D-170・D-171：ほかの並び順から「手動で並べ替え」へ切り替えたときの並び
 * （Laravel の ListOrderService::changeSort・CombinedViewService::changeSort と同じ）。
 * まだ並べていないものを、今出している並び（displayed）のまま一番上に入れ、その下に前に並べた順を続ける。
 * 初めて選んだときは、今の並びがそのまま手動の並びになる。
 */
export function intoCustomOrder<T extends SortableCard>(displayed: T[]): T[] {
  const unplaced = displayed.filter((list) => list.sort_order === null);
  const placed = displayed
    .filter((list) => list.sort_order !== null)
    .sort(COMPARE.custom);
  return withPositions([...unplaced, ...placed]);
}
