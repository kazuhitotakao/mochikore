import { ITEM_NAME_MAX_LENGTH } from "./validation";

// D-161（利用者の指示）：貼り付けた文を1行ずつ読み、グループの見出しと項目に分ける。
// 「テキストでコピー」（D-160）で出した文も、メモ帳・LINE・Markdown の箇条書きも読めるようにする。

// API-74・V-34：グループに入れないことを表す予約名（V-14）。この見出しの後の行はグループに入れない
export const UNGROUPED_NAME = "未分類";

// V-34：一度に追加できる項目の数（Laravel の PackingListItem::MAX_PASTED と同じ）
export const MAX_PASTED_ITEMS = 200;

export type PasteRow = {
  key: string;
  kind: "group" | "item";
  name: string;
  // 100文字で切ったか（D-143）。切った行には印を出す
  truncated: boolean;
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
        rows.push({ key: `r${index}`, kind: "group", ...cut(name) });
        return;
      }
    }

    // 「・□ 牛乳」のように印が重なっていても外す
    let name = line;
    for (let i = 0; i < 3; i += 1) {
      const stripped = name.replace(BULLET, "").trim();
      if (stripped === name) break;
      name = stripped;
    }
    if (name === "") return;
    rows.push({ key: `r${index}`, kind: "item", ...cut(name) });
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

export type PasteSection = {
  // null はグループに入れない
  group: string | null;
  items: string[];
};

/**
 * 行を API-74 の形にまとめる。最初の見出しより前と「未分類」の見出しの後の項目はグループに入れない。
 * 同じ見出しが2回出たら1つのグループにまとめる（送る中の同名は V-34 で断られるため）。
 */
export function toPastePayload(rows: readonly PasteRow[]): {
  items: string[];
  groups: { name: string; items: string[] }[];
} {
  const items: string[] = [];
  const groups = new Map<string, string[]>();
  let current: string | null = null;
  for (const row of rows) {
    if (row.kind === "group") {
      current = row.name === UNGROUPED_NAME ? null : row.name;
      if (current !== null && !groups.has(current)) groups.set(current, []);
      continue;
    }
    if (current === null) items.push(row.name);
    else groups.get(current)?.push(row.name);
  }
  return {
    items,
    groups: [...groups].map(([name, groupItems]) => ({
      name,
      items: groupItems,
    })),
  };
}

/** 行ごとに、どのグループに入るか（null はグループに入れない）。プレビューで中の項目を1段右に出すのに使う */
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
