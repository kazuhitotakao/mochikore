// D-253：隠したグループの中の項目。押して開いたときに名前とチェックの状態を出す
export type HiddenGroupItem = { id: number; name: string; isChecked: boolean };

type HiddenItemEntry = {
  kind: "item";
  id: number;
  name: string;
  // 入っているグループ。グループに入っていない項目は null
  group: { id: number; name: string } | null;
};

// D-250：「隠した項目・グループ」の一覧の1行。グループは中の項目の数、グループの中の項目はそのグループ名を添える
export type HiddenEntry =
  | { kind: "group"; id: number; name: string; items: HiddenGroupItem[] }
  | HiddenItemEntry;

// D-294：同じグループの隠した項目をまとめた、見出し付きのまとまり
export type HiddenSection = {
  kind: "section";
  id: number;
  name: string;
  items: HiddenItemEntry[];
};

/**
 * D-294（利用者が案から選んだ）：1つのグループに隠した項目が2件以上あれば、見出し（グループ名と「すべて再表示」）の下にまとめる。
 * 1件だけのグループは「すべて再表示」がいらないので、今までどおりグループ名を添えた1行のまま。
 * 隠したグループの行とグループに入っていない項目も変えない。entries はリストの並び（同じグループの項目は続いている）で届く
 */
export function hiddenRows(
  entries: readonly HiddenEntry[],
): (HiddenEntry | HiddenSection)[] {
  const rows: (HiddenEntry | HiddenSection)[] = [];
  for (const entry of entries) {
    const last = rows.at(-1);
    if (entry.kind === "group" || entry.group === null) {
      rows.push(entry);
    } else if (last?.kind === "section" && last.id === entry.group.id) {
      last.items.push(entry);
    } else if (last?.kind === "item" && last.group?.id === entry.group.id) {
      rows[rows.length - 1] = {
        kind: "section",
        ...entry.group,
        items: [last, entry],
      };
    } else {
      rows.push(entry);
    }
  }
  return rows;
}
