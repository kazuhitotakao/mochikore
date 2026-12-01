import { UNGROUPED_NAME } from "./pasteText";

// D-160（利用者の指示）：リストの中身を文字にして、LINE・メモ帳・メールなどへ貼れるようにする。
// 形は3つ。箇条書き（初め）はリスト名・グループ名・項目名・メモ、チェック欄つきは箇条書きにチェックの状態を足したもの、
// 名前だけは項目名を1行ずつ。並びは画面と同じ（グループの順、その中の項目の順、グループに入っていない項目は最後。
// グループの見出しがあるときは、グループに入っていない項目の前に「【未分類】」を付ける）。
export type TextFormat = "bullets" | "checkboxes" | "names";

export const TEXT_FORMATS: readonly TextFormat[] = [
  "bullets",
  "checkboxes",
  "names",
];

export type TextExportOptions = {
  format: TextFormat;
  // チェック済みの項目も入れるか。公開リスト（チェックの状態を持たない、D-32）では使わない
  includeChecked: boolean;
  // メモも入れるか。名前だけの形では使わない
  includeMemo: boolean;
};

// 利用者の指示：初めは箇条書き・チェック済みは入れない・メモは入れる
export const DEFAULT_TEXT_EXPORT: TextExportOptions = {
  format: "bullets",
  includeChecked: false,
  includeMemo: true,
};

export type TextSourceItem = {
  name: string;
  memo: string | null;
  is_checked: boolean;
  group_id: number | null;
};

export type TextSource = {
  title: string;
  groups: readonly { id: number; name: string }[];
  // 画面と同じ順に並んだ項目
  items: readonly TextSourceItem[];
};

// メモの途中の改行は「／」にして、1行に収める（貼った先で項目の区切りと見分けがつくように）
function memoText(memo: string): string {
  return memo
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("／");
}

function itemLine(item: TextSourceItem, options: TextExportOptions): string {
  if (options.format === "names") return item.name;
  const mark =
    options.format === "checkboxes" ? (item.is_checked ? "☑ " : "□ ") : "・";
  const memo = options.includeMemo && item.memo ? memoText(item.memo) : "";
  return `${mark}${item.name}${memo ? `（${memo}）` : ""}`;
}

/** リストの中身を、選んだ形の文字にする。入れる項目がなければ空文字 */
export function listToText(
  source: TextSource,
  options: TextExportOptions,
): string {
  const items = source.items.filter(
    (item) => options.includeChecked || !item.is_checked,
  );
  if (items.length === 0) return "";

  if (options.format === "names") {
    const ordered = [
      ...source.groups.flatMap((group) =>
        items.filter((item) => item.group_id === group.id),
      ),
      ...items.filter((item) => item.group_id === null),
    ];
    return ordered.map((item) => itemLine(item, options)).join("\n");
  }

  const sections: string[] = [];
  for (const group of source.groups) {
    const inGroup = items.filter((item) => item.group_id === group.id);
    // 入れる項目がないグループは、見出しも出さない
    if (inGroup.length === 0) continue;
    sections.push(
      [
        `【${group.name}】`,
        ...inGroup.map((item) => itemLine(item, options)),
      ].join("\n"),
    );
  }
  const ungrouped = items.filter((item) => item.group_id === null);
  if (ungrouped.length > 0) {
    const lines = ungrouped.map((item) => itemLine(item, options));
    // 利用者の指示：グループの見出しがあるときは「【未分類】」を付ける。見出しがないと、この文を別のリストに貼ったとき
    // （D-161）に直前のグループへ入ってしまうため。グループの見出しが1つもないときは付けない
    sections.push(
      (sections.length > 0 ? [`【${UNGROUPED_NAME}】`, ...lines] : lines).join(
        "\n",
      ),
    );
  }
  return [source.title, ...sections].join("\n\n");
}
