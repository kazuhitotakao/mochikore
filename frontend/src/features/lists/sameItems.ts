// D-284：くり返し使うリスト（D-286。はじめは買い物のリストだけだった）で、同じ名前の項目を見分ける・まとめるための決まり。
// 「いつもの」・「最近買ったもの」・買い足し候補（usualShopping・restock）と追加欄の候補（purchaseSuggestions）で共有し、
// 画面ごとに別の比べ方を作らない。まとめるのは表示だけで、項目・チェックの履歴は消さず、足し合わせもしない

type Named = { name: string };
type Placed = Named & { group_id: number | null };
type Described = Placed & { memo: string | null };

/**
 * 比べる形。全角と半角・大文字と小文字・ひらがなとカタカナの違いと、前後の空白をなくす（D-277。自分のリストの検索
 * useOwnListSearch と同じ考え方）。半角カナの濁点も NFKC で1文字にまとまる。
 * 全体が同じかで比べ、一部だけ合うもの（牛乳と低脂肪牛乳）は別のものにする
 */
export function purchaseKey(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (char) =>
      String.fromCharCode(char.charCodeAt(0) - 0x60),
    )
    .trim();
}

/** 同じグループの、同じ名前の項目か。隣に並べるのに使う（グループをまたいでは寄せない） */
export function sameNameKey(item: Placed): string {
  return JSON.stringify([item.group_id, purchaseKey(item.name)]);
}

/**
 * 見分けのつかない同じ項目か。グループ・名前・メモがどれも同じ（メモは、ない同士も同じ）。
 * メモも名前と同じ形にして全体で比べ、少しでも違えば別のものにする
 */
export function sameItemKey(item: Described): string {
  return JSON.stringify([item.group_id, ...labelParts(item)]);
}

/** 名前とメモが同じか（グループは見ない）。グループの見出しのない並びで、グループ名を添えるかを決める */
export function sameLabelKey(item: Named & { memo: string | null }): string {
  return JSON.stringify(labelParts(item));
}

function labelParts(item: Named & { memo: string | null }): string[] {
  return [purchaseKey(item.name), purchaseKey(item.memo ?? "")];
}

/**
 * 同じ鍵の行を隣に寄せる。その鍵が最初に出た位置へ集め、ほかの並びは変えない
 * （Map は足した順に並ぶ）
 */
export function gatherSame<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): Row[] {
  const gathered = new Map<string, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const same = gathered.get(key);
    if (same) same.push(row);
    else gathered.set(key, [row]);
  }
  return [...gathered.values()].flat();
}

/**
 * 見分けのつかない同じ項目を、1行にまとめる。出すのは最後にチェックした項目（同じ日時なら先に並ぶほう）で、
 * 位置は最初に出た所。ほかの項目は画面に出さないだけで、何も変えない。
 * D-285：非表示にした項目と見えている項目が混ざるときは、見えている項目を出す（選んだときに、非表示にした項目を
 * 意図せず戻さない）。どれも非表示なら、その中で最後にチェックした項目
 */
export function mergeSameItems<
  Item extends Described & {
    last_checked_at: string | null;
    is_hidden: boolean;
  },
>(items: readonly Item[]): Item[] {
  const merged = new Map<string, Item>();
  for (const item of items) {
    const key = sameItemKey(item);
    const shown = merged.get(key);
    if (shown === undefined || isShownFirst(item, shown)) {
      merged.set(key, item);
    }
  }
  return [...merged.values()];
}

function isShownFirst(
  item: { last_checked_at: string | null; is_hidden: boolean },
  other: { last_checked_at: string | null; is_hidden: boolean },
): boolean {
  if (item.is_hidden !== other.is_hidden) return !item.is_hidden;
  return checkedTime(item) > checkedTime(other);
}

function checkedTime(item: { last_checked_at: string | null }): number {
  return item.last_checked_at === null ? 0 : Date.parse(item.last_checked_at);
}
