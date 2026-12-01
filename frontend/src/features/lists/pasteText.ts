import { ITEM_NAME_MAX_LENGTH } from "./validation";

// D-161（利用者の指示）：貼り付けた文を1行ずつ読み、グループの見出しと項目に分ける。
// 「テキストでコピー」（D-160）で出した文も、メモ帳・LINE・Markdown の箇条書きも読めるようにする。

// API-74・V-34：グループに入れないことを表す予約名（V-14）。この見出しの後の行はグループに入れない
export const UNGROUPED_NAME = "未分類";

// V-34：一度に追加できる項目の数（Laravel の PackingListItem::MAX_PASTED と同じ）
export const MAX_PASTED_ITEMS = 200;

// API-74 で送る項目1件（D-163）
export type PasteItemInput = { name: string; is_checked: boolean };

export type PasteRow = {
  key: string;
  kind: "group" | "item";
  name: string;
  // 100文字で切ったか（D-143）。切った行には印を出す
  truncated: boolean;
  // D-163：行の頭にチェック済みの印（☑・☒・✓・✔・✅・「- [x]」）があったか。見出しの行はいつも false
  checked: boolean;
  // D-164：プレビューの「グループから外す」で、見出しの下にあってもグループに入れない項目。行の位置は変えない
  outside?: boolean;
};

// 見出しとはっきり言える形だけ（利用者の指示）。「衣類:」のような行は項目にする
const HEADINGS = [
  // 【衣類】（「テキストでコピー」の形）
  /^【\s*(.+?)\s*】$/u,
  // ■衣類・◆衣類
  /^[■◆]\s*(.+)$/u,
  // Markdown の # 衣類 〜 ###### 衣類（後ろの # は飾りなので外す）
  /^#{1,6}\s+(.+?)(?:\s+#+)?$/u,
];

// 行の頭の印。Markdown のチェック欄（- [ ]・- [x]）、箇条書きの印・チェック欄の印、「1.」「1)」の番号。
// 「1.」は後ろに空白があるときだけ（「1.5Lの水」を崩さない）。□ は項目の印で、■ は見出し
const BULLET =
  /^(?:[-*+]\s+\[[ xX]\]|[・･•●○◦‐\-−–—*＊+＋□☐☑☒✓✔✅]|\d{1,3}[.．](?=\s)|\d{1,3}[)）])\s*/u;

// D-163（利用者の指示）：チェック済みの印。行の頭で外した印の中にあればチェック済みとみなす。
// □・☐・「- [ ]」・・・印なしは未チェック。名前の途中の記号は見ない（外さない）
const CHECKED_MARK = /^(?:[-*+]\s+\[[xX]\]|[☑☒✓✔✅])/u;

// 名前に入れられない文字（V-08）。タブなどは空白にする
const TABS = /[\t\x0b\x0c\x85\u2028\u2029]+/gu;

function cut(name: string): { name: string; truncated: boolean } {
  const chars = Array.from(name);
  if (chars.length <= ITEM_NAME_MAX_LENGTH) return { name, truncated: false };
  return {
    name: chars.slice(0, ITEM_NAME_MAX_LENGTH).join("").trim(),
    truncated: true,
  };
}

/** 貼り付けた文を、見出し（グループ）と項目の行に分ける。空の行と、印だけの行は飛ばす */
export function parsePastedText(text: string): PasteRow[] {
  const rows: PasteRow[] = [];
  text.split(/\r\n|\r|\n/).forEach((raw, index) => {
    const line = raw.replace(TABS, " ").trim();
    if (line === "") return;

    for (const heading of HEADINGS) {
      const match = heading.exec(line);
      const name = match?.[1]?.trim();
      if (name) {
        rows.push({
          key: `r${index}`,
          kind: "group",
          checked: false,
          ...cut(name),
        });
        return;
      }
    }

    // 「・□ 牛乳」のように印が重なっていても外す
    let name = line;
    let checked = false;
    for (let i = 0; i < 3; i += 1) {
      if (CHECKED_MARK.test(name)) checked = true;
      const stripped = name.replace(BULLET, "").trim();
      if (stripped === name) break;
      name = stripped;
    }
    if (name === "") return;
    rows.push({ key: `r${index}`, kind: "item", checked, ...cut(name) });
  });
  return rows;
}

/** D-161：2行以上を読み取れたときだけ、まとめて追加のダイアログを出す（1行だけなら今までどおり貼る） */
export function hasSeveralRows(text: string): boolean {
  return parsePastedText(text).length >= 2;
}

/** 「分けずに1件として貼る」。今までどおり改行・タブを空白にした1行（V-08） */
export function asOneLine(text: string): string {
  return text.replace(/[\t\n\x0b\x0c\r\x85\u2028\u2029]+/gu, " ").trim();
}

/**
 * 行を API-74 の形にまとめる。最初の見出しより前と「未分類」の見出しの後の項目はグループに入れない。
 * 同じ見出しが2回出たら1つのグループにまとめる（送る中の同名は V-34 で断られるため）。
 * D-163：keepChecks のときだけ、行の頭のチェック済みの印をチェック状態として送る。引き継がないときは全部 false
 */
export function toPastePayload(
  rows: readonly PasteRow[],
  keepChecks: boolean,
): {
  items: PasteItemInput[];
  groups: { name: string; items: PasteItemInput[] }[];
} {
  const items: PasteItemInput[] = [];
  const groups = new Map<string, PasteItemInput[]>();
  let current: string | null = null;
  for (const row of rows) {
    if (row.kind === "group") {
      current = row.name === UNGROUPED_NAME ? null : row.name;
      if (current !== null && !groups.has(current)) groups.set(current, []);
      continue;
    }
    const item = { name: row.name, is_checked: keepChecks && row.checked };
    if (current === null || row.outside) items.push(item);
    else groups.get(current)?.push(item);
  }
  return {
    items,
    groups: [...groups].map(([name, groupItems]) => ({
      name,
      items: groupItems,
    })),
  };
}

/**
 * 行ごとに、上の見出しのグループ（位置で決まる。null は見出しがない・「未分類」の見出し）。
 * プレビューで、中の項目を1段右に出す・「グループから外す」を出すかを決めるのに使う。
 * 実際に入るグループは、outside の項目なら null（`toPastePayload` と同じ）
 */
export function rowGroups(rows: readonly PasteRow[]): (string | null)[] {
  let current: string | null = null;
  return rows.map((row) => {
    if (row.kind === "group") {
      current = row.name === UNGROUPED_NAME ? null : row.name;
      return null;
    }
    return current;
  });
}

// 見出しのグループに入る項目の行（次の見出しの手前まで）の番号。グループの外へ出した項目は入れない
function itemsUnder(rows: readonly PasteRow[], index: number): number[] {
  const under: number[] = [];
  for (let i = index + 1; i < rows.length && rows[i].kind === "item"; i += 1) {
    if (!rows[i].outside) under.push(i);
  }
  return under;
}

/** 見出しの下に続く項目の数（「項目ごと外す」を出すか・件数に使う） */
export function countItemsUnder(
  rows: readonly PasteRow[],
  key: string,
): number {
  const index = rows.findIndex((row) => row.key === key);
  return index < 0 ? 0 : itemsUnder(rows, index).length;
}

/**
 * D-164（利用者の指示）：見出しをやめるとき、中の項目を一つ上のグループに入れず、グループの外へ出す。
 * mode が "item" なら見出しを項目にし（その項目もグループの外）、"remove" なら見出しだけ外し、
 * "removeAll" なら見出しと中の項目を全部外す
 */
export function dropHeading(
  rows: readonly PasteRow[],
  key: string,
  mode: "item" | "remove" | "removeAll",
): PasteRow[] {
  const index = rows.findIndex((row) => row.key === key);
  if (index < 0 || rows[index].kind !== "group") return [...rows];
  const under = new Set(itemsUnder(rows, index));
  return rows.flatMap((row, i) => {
    if (i === index) {
      return mode === "item"
        ? [{ ...row, kind: "item" as const, checked: false, outside: true }]
        : [];
    }
    if (!under.has(i)) return [row];
    return mode === "removeAll" ? [] : [{ ...row, outside: true }];
  });
}
