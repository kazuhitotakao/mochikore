import { UNGROUPED_NAME } from "./pasteText";
import { listSections } from "./ungroupedPlacement";

// D-160（利用者の指示）：リストの中身を文字にして、LINE・メモ帳・メールなどへ貼れるようにする。
// 形は3つ。箇条書き（初め）はリスト名・グループ名・項目名・メモ、チェック欄つきは箇条書きにチェックの状態を足したもの、
// 名前だけは項目名を1行ずつ。並びは画面と同じ（グループの順、その中の項目の順、グループに入っていない項目は置いた場所、D-295。
// グループの見出しの後に来る、グループに入っていない項目の前には「【未分類】」を付ける）。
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
  // D-295：未分類の項目を、どのグループのすぐ上に出すか（null はいちばん下）。groups にあるグループにそろえて渡す
  above_group_id: number | null;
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

// 項目の名前とメモ（「Tシャツ（白・2枚）」）。文と書式つき（D-178）で同じ言葉にする
function itemLabel(item: TextSourceItem, options: TextExportOptions): string {
  const memo = options.includeMemo && item.memo ? memoText(item.memo) : "";
  return `${item.name}${memo ? `（${memo}）` : ""}`;
}

function itemLine(item: TextSourceItem, options: TextExportOptions): string {
  if (options.format === "names") return item.name;
  const mark =
    options.format === "checkboxes" ? (item.is_checked ? "☑ " : "□ ") : "・";
  return `${mark}${itemLabel(item, options)}`;
}

type Section = {
  // グループの見出し。null は見出しを付けない（前にグループの見出しがない、グループに入っていない項目）
  heading: string | null;
  items: TextSourceItem[];
};

/** 入れる項目を、画面と同じ並びの区切り（グループの順、グループに入っていない項目は置いた場所）に分ける */
function sectionsOf(source: TextSource, options: TextExportOptions): Section[] {
  const items = source.items.filter(
    (item) => options.includeChecked || !item.is_checked,
  );
  const sections: Section[] = [];
  let previousIsGroup = false;
  for (const { group, items: inSection } of listSections(
    source.groups,
    items,
  )) {
    // 入れる項目がないグループは、見出しも出さない
    if (inSection.length === 0) continue;
    if (group) {
      sections.push({ heading: group.name, items: inSection });
    } else if (previousIsGroup || sections.length === 0) {
      // 利用者の指示：グループの見出しの後では「【未分類】」を付ける。見出しがないと、この文を別のリストに貼ったとき
      // （D-161）に直前のグループへ入ってしまうため。前にグループの見出しが1つもないときは付けない
      sections.push({
        heading: previousIsGroup ? UNGROUPED_NAME : null,
        items: inSection,
      });
    } else {
      // 間のグループに入れる項目がなく、未分類が続くときは、1つにまとめる
      sections[sections.length - 1].items.push(...inSection);
    }
    previousIsGroup = group !== null;
  }
  return sections;
}

/** リストの中身を、選んだ形の文字にする。入れる項目がなければ空文字 */
export function listToText(
  source: TextSource,
  options: TextExportOptions,
): string {
  const sections = sectionsOf(source, options);
  if (sections.length === 0) return "";

  if (options.format === "names") {
    return sections
      .flatMap((section) => section.items)
      .map((item) => itemLine(item, options))
      .join("\n");
  }

  return [
    source.title,
    ...sections.map((section) =>
      [
        ...(section.heading === null ? [] : [`【${section.heading}】`]),
        ...section.items.map((item) => itemLine(item, options)),
      ].join("\n"),
    ),
  ].join("\n\n");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * D-178（利用者の指示）：「コピー」で文（listToText）と一緒にクリップボードへ入れる書式つき（HTML）。
 * どちらを使うかは貼り先が選ぶ。LINE・メモ帳などは文のまま、Notion・Google ドキュメント・Obsidian など書式を扱える貼り先では、
 * グループが見出し、項目が箇条書き（チェック欄つきはチェック欄）になる（Obsidian では Markdown の「## 衣類」「- Tシャツ」「- [x] 靴下」）。
 * 「Markdown」という形式は増やさない（利用者の指示）。中身・並び・言葉は文と同じにする。
 * 名前だけは付ける書式がないので null（文だけを入れる）
 */
export function listToHtml(
  source: TextSource,
  options: TextExportOptions,
): string | null {
  if (options.format === "names") return null;
  const sections = sectionsOf(source, options);
  if (sections.length === 0) return null;

  const checkboxes = options.format === "checkboxes";
  const parts = [`<p>${escapeHtml(source.title)}</p>`];
  for (const section of sections) {
    if (section.heading !== null) {
      parts.push(`<h2>${escapeHtml(section.heading)}</h2>`);
    }
    const items = section.items.map((item) => {
      const label = escapeHtml(itemLabel(item, options));
      // GitHub が Markdown の「- [ ]」「- [x]」を描くのと同じ形にして、貼り先にチェック欄として読ませる
      return checkboxes
        ? `<li class="task-list-item"><input type="checkbox" disabled${item.is_checked ? " checked" : ""}> ${label}</li>`
        : `<li>${label}</li>`;
    });
    parts.push(
      checkboxes
        ? `<ul class="contains-task-list">${items.join("")}</ul>`
        : `<ul>${items.join("")}</ul>`,
    );
  }
  // 日本語が文字化けする貼り先があるので、文字コードを添える
  return `<meta charset="utf-8">${parts.join("")}`;
}
