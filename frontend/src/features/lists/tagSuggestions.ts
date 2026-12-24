import { clientApi } from "@/lib/api/client";
import type { TagSuggestions } from "@/types/api";

// D-176 と同じく、読めた「タグを選択」のおすすめ（API-94）はカテゴリーごとに覚えておき、次に開いたときにすぐ出す。
// 開いている間だけメモリに持つ（端末には残さない）
const remembered = new Map<number, TagSuggestions>();
// 同じカテゴリーを読んでいる間は同じ通信を使い、先読みと開いたときの読み込みを重ねない
const loading = new Map<number, Promise<TagSuggestions>>();

export function rememberedTagSuggestions(
  categoryId: number,
): TagSuggestions | undefined {
  return remembered.get(categoryId);
}

export function loadTagSuggestions(
  categoryId: number,
  userActivity = true,
): Promise<TagSuggestions> {
  const current = loading.get(categoryId);
  if (current) return current;
  const request = clientApi<TagSuggestions>(
    `/tags/suggestions?category_id=${categoryId}`,
    { userActivity },
  )
    .then((value) => {
      remembered.set(categoryId, value);
      return value;
    })
    .finally(() => loading.delete(categoryId));
  loading.set(categoryId, request);
  return request;
}

/**
 * D-267：「タグを選択」を開く前に読んでおく。開いたときに、「どんな場面？」の切り替えを出すか
 * （カテゴリー関連が0件なら出さない）が決まった状態で出し、出した切り替えを読み終えてから消さないようにする。
 * 先読みなので期限は延ばさない（D-36）。失敗しても、開いたときにもう一度読む
 */
export function prefetchTagSuggestions(categoryId: number): void {
  if (remembered.has(categoryId)) return;
  loadTagSuggestions(categoryId, false).catch(() => {});
}
