import type { SavedGroup, SavedItem } from "@/types/api";

/**
 * D-176：「よく使う項目から追加」（SC-08）で最後に読んだ候補。カテゴリーごとに、よく使う項目（API-31）と
 * よく使うグループ（API-39）を覚える。次に開いたとき・カテゴリーを戻したときにすぐ出し、裏で読み直して入れ替える
 * （D-148 の画面の使い回しと同じ考え）。メモリだけに持ち、ブラウザには保存しない。
 * ログイン・ログアウトの後はページを読み込み直す（lib/reloadTo.ts）ので、前の人の候補は残らない
 */
type Candidates = { items?: SavedItem[]; groups?: SavedGroup[] };

// カテゴリーは10種類で固定なので、数を限らない
const candidates = new Map<number, Candidates>();

/** 読み込めたよく使う項目を覚える */
export function rememberSavedItems(categoryId: number, rows: SavedItem[]) {
  candidates.set(categoryId, { ...candidates.get(categoryId), items: rows });
}

/** 読み込めたよく使うグループを覚える */
export function rememberSavedGroups(categoryId: number, rows: SavedGroup[]) {
  candidates.set(categoryId, { ...candidates.get(categoryId), groups: rows });
}

/** 最後に読んだ候補。まだ読んでいなければ undefined */
export function lastSavedCandidates(
  categoryId: number,
): Candidates | undefined {
  return candidates.get(categoryId);
}

/** 登録解除した候補を、覚えた候補からも外す（どのカテゴリーにあったかは問わない） */
export function forgetSavedCandidate(kind: "items" | "groups", id: number) {
  for (const [categoryId, entry] of candidates) {
    const rows = entry[kind];
    if (!rows?.some((row) => row.id === id)) continue;
    candidates.set(categoryId, {
      ...entry,
      [kind]: rows.filter((row) => row.id !== id),
    });
  }
}

/**
 * 候補を保存した・ほかの画面で登録解除した後に、覚えた候補を全部捨てる。
 * 次に開いたときは、今までどおり読み込みを待って最新の候補を出す（古い候補を出してから入れ替わらないように）
 */
export function forgetSavedCandidates() {
  candidates.clear();
}
