import type { PackingListItem } from "@/types/api";
import { purchaseKey, sameLabelKey } from "./sameItems";
import { savedCheckedAt } from "./savedChecks";

// D-279（利用者の指示）：リストの上の買い足し候補の行（SC-07-30。買い物以外のリストでは「そろそろやること」）。
// 候補そのものは「いつもの」の買い足し候補（D-278、restock.ts・usualShopping.ts の restockOf）をそのまま使い、
// ここでは、上の行にだけ出さないもの（隠した項目・「×」で見送った項目）を除く決まりと、
// 見送り・表示の設定をこの端末のブラウザに覚える形を決める。サーバーには送らず、ほかの端末・メンバーとは共有しない。
// 覚えるのは利用者・リスト・項目のIDと日時の数字だけで、項目の名前・メモは入れない。

// 利用者ごとに1つの値にまとめる（同じ端末の別のアカウントと混ぜない）。値は
// {"lists":{"リストID":{"off":true,"skipped":{"項目ID":見送ったときの前回のチェック（ミリ秒）},"at":書いた時刻}}}
export const RESTOCK_BAR_KEY_PREFIX = "mochikore:restock-bar:";
// 増え続けないよう、覚えるリストと、リストごとの見送りの数を限る。リストは最後に書いた順、
// 見送りは前回のチェックが新しい順に残す（超えるのは、見送りを100件のリストで続けたときだけ）
export const RESTOCK_BAR_MAX_LISTS = 100;
export const RESTOCK_BAR_MAX_SKIPPED = 200;
// ページを読み込んだ直後の文（restockBarScript）が行に付ける印。見た目は globals.css で変える
export const RESTOCK_BAR_ATTRIBUTE = "data-restock-bar";

/** この端末に覚えた、リストごとの設定と見送り */
export type RestockBarMemory = {
  // 「…」の「買い足し候補を上に表示」をオフにしたか（初めはオン）
  off: boolean;
  // 見送った項目のID → 見送ったときの、その項目の前回のチェック（ミリ秒）
  skipped: ReadonlyMap<number, number>;
};

type StoredList = RestockBarMemory & {
  // 最後に書いた時刻（ミリ秒）。覚えるリストを限るときに、古いものから消す
  at: number;
};

export type RestockBarStore = ReadonlyMap<number, StoredList>;

export const NO_RESTOCK_BAR_MEMORY: RestockBarMemory = {
  off: false,
  skipped: new Map(),
};

export function restockBarKey(userId: number): string {
  return `${RESTOCK_BAR_KEY_PREFIX}${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * 覚えた値を読む。書き換えられた・壊れた値でも画面が止まらないよう、形の合う所だけを使い、
 * 読めなければ何も覚えていないことにする（行は出る・設定はオン）
 */
export function parseRestockBar(raw: string | null): Map<number, StoredList> {
  const lists = new Map<number, StoredList>();
  if (!raw) return lists;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return lists;
  }
  if (!isRecord(value) || !isRecord(value.lists)) return lists;
  for (const [listKey, entry] of Object.entries(value.lists)) {
    const listId = Number(listKey);
    if (!isId(listId) || !isRecord(entry)) continue;
    const skipped = new Map<number, number>();
    if (isRecord(entry.skipped)) {
      for (const [itemKey, at] of Object.entries(entry.skipped)) {
        const itemId = Number(itemKey);
        if (isId(itemId) && isTime(at)) skipped.set(itemId, at);
      }
    }
    const off = entry.off === true;
    if (!off && skipped.size === 0) continue;
    lists.set(listId, { off, skipped, at: isTime(entry.at) ? entry.at : 0 });
  }
  return lists;
}

// 覚える値にする。覚えるものがなくなったら null（値ごと消す）
function serialize(lists: ReadonlyMap<number, StoredList>): string | null {
  const kept = [...lists]
    .filter(([, list]) => list.off || list.skipped.size > 0)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, RESTOCK_BAR_MAX_LISTS);
  if (kept.length === 0) return null;
  return JSON.stringify({
    lists: Object.fromEntries(
      kept.map(([listId, list]) => [
        listId,
        {
          ...(list.off && { off: true }),
          ...(list.skipped.size > 0 && {
            skipped: Object.fromEntries(
              [...list.skipped]
                .sort(([, a], [, b]) => b - a)
                .slice(0, RESTOCK_BAR_MAX_SKIPPED),
            ),
          }),
          at: list.at,
        },
      ]),
    ),
  });
}

// 項目の前回のチェック（ミリ秒）。自分のチェックの保存の前に画面へ出していた端末の時刻は、保存できた日時に直す
// （画面に出す文字ではなく、Laravel が記録した日時で比べる）
function checkedTime(item: PackingListItem): number | null {
  const at = savedCheckedAt(item.id, item.last_checked_at);
  if (at === null) return null;
  const time = Date.parse(at);
  return Number.isNaN(time) ? null : time;
}

/**
 * 見送った項目か。見送ったときの前回のチェックから、新しいチェックが付いていない間は見送ったまま
 * （次に買って、また時期が来たら出す）。チェックの取り消し・履歴の削除で前回のチェックが前の日時へ戻っても、
 * 見送りは外さない（D-122・D-245・D-288 で日時が戻るだけのときに、見送った候補が出直さないように）
 */
export function isSkipped(
  item: PackingListItem,
  skipped: ReadonlyMap<number, number>,
): boolean {
  const skippedAt = skipped.get(item.id);
  if (skippedAt === undefined) return false;
  const time = checkedTime(item);
  return time !== null && time <= skippedAt;
}

/**
 * リストの上の行に出す候補。「いつもの」の買い足し候補（restock。20件までに絞った後）から、
 * 隠した項目（D-285。隠したグループの中の項目は、もともと候補に入らない、D-293）と見送った項目を除く。
 * 絞った後に除くので、上の行の候補はいつも「いつもの」の買い足し候補の中にある。並びも同じ
 */
export function restockBarCandidates(
  restock: readonly PackingListItem[],
  skipped: ReadonlyMap<number, number>,
): PackingListItem[] {
  return restock.filter((item) => !item.is_hidden && !isSkipped(item, skipped));
}

/**
 * 上の行に出す名前（2件まで）。先頭の候補と、その次の、名前の違う候補。
 * メモだけが違う同じ名前の候補（D-284）が続くときに「おしりふき・おしりふき」と並べない
 */
export function restockBarNames(
  candidates: readonly PackingListItem[],
): string[] {
  const first = candidates[0];
  if (!first) return [];
  const firstKey = purchaseKey(first.name);
  const second = candidates.find((item) => purchaseKey(item.name) !== firstKey);
  return second ? [first.name, second.name] : [first.name];
}

// 文字の幅（文字の大きさを1とした数）の見積もり。画面の書体（Noto Sans JP）で測った値より少なくしない。
// 英数字・記号は広い文字（@ % m M w W）を1、ほかの大文字と & を0.75、残りを0.65、半角カナを0.5、
// かな・漢字・全角を1、絵文字と、そのほかの記号・文字（広いものがある）を1.4にする
function charWidth(code: number): number {
  if (code >= 0xff61 && code <= 0xff9f) return 0.5;
  if (code > 0xffff || (code > 0x7e && code < 0x3000)) return 1.4;
  if (code > 0x7e) return 1;
  const char = String.fromCharCode(code);
  if ("@%mMwW".includes(char)) return 1;
  return (code >= 0x41 && code <= 0x5a) || char === "&" ? 0.75 : 0.65;
}

/**
 * 名前のおおよその幅（文字の大きさを1とした数）。行に2件の名前を並べるとき、短い名前の余りを長い名前に回すために使う
 * （RestockBarRow・globals.css の restock-name）。幅は測らず（測ると、開いた直後に一度出してから替わる）、文字の種類で見積もる。
 * 少なく見積もると2件が入りきらず「1件とほかn件」に替わるので、多めに見積もる（多すぎても、長い名前が少し早く省かれるだけ）
 */
export function restockNameWidth(name: string): number {
  let width = 0;
  for (const char of name) width += charWidth(char.codePointAt(0) ?? 0);
  return Math.ceil(width * 10) / 10;
}

/** 「ほか2件」。名前を出した残りがなければ空 */
export function restockBarRest(total: number, named: number): string {
  return total > named ? `ほか${total - named}件` : "";
}

/**
 * 「×」で見送る項目。上の行の候補と、それと同じ商品（名前とメモが同じ、D-284）のほかの項目。
 * 候補は同じ商品のうち最後に買った1つなので（D-278）、その履歴を消す・その項目を削除すると、同じ商品の別の項目が
 * 候補に替わる。そのときに見送った商品が出直さないよう、一緒に見送る（どの項目も、新しくチェックしたらまた出る）。
 * items は「いつもの」に渡す項目（隠した項目も入る）
 */
export function restockBarSkipTargets(
  candidates: readonly PackingListItem[],
  items: readonly PackingListItem[],
): PackingListItem[] {
  const products = new Set(candidates.map(sameLabelKey));
  return items.filter((item) => products.has(sameLabelKey(item)));
}

/**
 * 「×」で見送る。今、上の行に出している候補（「ほかn件」の分も。restockBarSkipTargets）を、それぞれの前回のチェックと一緒に覚える。
 * 一時的に候補から外れた項目の見送りは消さない。消すのは、リストからなくなった項目の分だけ
 * （itemIds は、隠した項目・チェック済みも含む、このリストの全部の項目のID）
 */
export function skipRestockBar(
  raw: string | null,
  listId: number,
  candidates: readonly PackingListItem[],
  itemIds: Iterable<number>,
  now: number,
): string | null {
  const lists = parseRestockBar(raw);
  const current = lists.get(listId);
  const existing = new Set(itemIds);
  const skipped = new Map(
    [...(current?.skipped ?? [])].filter(([itemId]) => existing.has(itemId)),
  );
  for (const item of candidates) {
    const time = checkedTime(item);
    if (time !== null) skipped.set(item.id, time);
  }
  lists.set(listId, { off: current?.off ?? false, skipped, at: now });
  return serialize(lists);
}

/** 「…」の「買い足し候補を上に表示」を変える。見送りは変えない（オフにしてオンへ戻しても、見送った候補は出さない） */
export function setRestockBarShown(
  raw: string | null,
  listId: number,
  shown: boolean,
  now: number,
): string | null {
  const lists = parseRestockBar(raw);
  const current = lists.get(listId);
  lists.set(listId, {
    off: !shown,
    skipped: current?.skipped ?? new Map(),
    at: now,
  });
  return serialize(lists);
}

/**
 * ページを読み込んだ直後（React が動く前）に動かす文。サーバーは端末に覚えた見送り・設定を知らないので、
 * 行はいったん全部の候補で描いて送る。この文が覚えた値を読み、出さない行は描く前に隠し（off）、
 * 一部を見送っている行は名前だけを隠す（wait）。React が動いたら、覚えた値で描き直して印を外す（RestockBarRow）。
 * 見送った候補が一瞬出る・行が後から割り込んで一覧が動くのを防ぐ。
 * この時点では lib/deviceMemory.ts を使えないので、localStorage を直接読む（lib/textSize.ts の文と同じ）。
 * 入れるのはIDと日時の数字だけ。決まりは isSkipped・restockBarCandidates と同じにする
 */
export function restockBarScript(
  userId: number,
  listId: number,
  candidates: readonly PackingListItem[],
): string {
  const checks = candidates.map((item) => [item.id, checkedTime(item) ?? 0]);
  return `(function(){try{var e=document.currentScript.parentElement,m=JSON.parse(localStorage.getItem(${JSON.stringify(restockBarKey(userId))})).lists[${JSON.stringify(String(listId))}],c=${JSON.stringify(checks)},n=0,i,a;if(!m)return;for(i=0;i<c.length;i++){a=m.skipped&&m.skipped[c[i][0]];if(typeof a==="number"&&c[i][1]>0&&c[i][1]<=a)n++}if(m.off===true||n===c.length)e.setAttribute(${JSON.stringify(RESTOCK_BAR_ATTRIBUTE)},"off");else if(n>0)e.setAttribute(${JSON.stringify(RESTOCK_BAR_ATTRIBUTE)},"wait")}catch(x){}})()`;
}
