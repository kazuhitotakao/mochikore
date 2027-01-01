import type { ReuseWords } from "@/features/lists/recurring";
import { restockCandidates } from "@/features/lists/restock";
import {
  gatherSame,
  mergeSameItems,
  purchaseKey,
  sameItemKey,
  sameLabelKey,
  sameNameKey,
} from "@/features/lists/sameItems";
import { isFailedCheck, savedCheckedAt } from "@/features/lists/savedChecks";
import { isOnList } from "@/features/lists/shownContents";
import type {
  PackingListGroup,
  PackingListItem,
  ReusedItem,
} from "@/types/api";

// D-273：「最近買ったもの」に出す件数と、「もっと見る（n件）」を押す前に出す件数
export const RECENT_PURCHASES_MAX = 20;
export const RECENT_PURCHASES_INITIAL = 5;

export type UsualSection = {
  key: string;
  // 未分類は見出しを出さない（SC-07-6 と同じ）
  name: string | null;
  items: PackingListItem[];
};

// 「いつもの」のタブに出すもの。上から、買い足し候補（そろそろ買う時期の項目、D-278）、定番（2回以上チェックした項目）、
// 「最近買ったもの」（1回だけチェックした項目）。くり返し使うリスト（D-286）ならどのカテゴリーでも出し、
// 買い物以外では見出しを「そろそろやること」「最近チェックしたもの」にする（D-287、recurring.ts の reuseWords）
export type UsualShopping = {
  restock: PackingListItem[];
  sections: UsualSection[];
  recent: PackingListItem[];
  // D-284：今日のリストに、見分けのつかない同じ項目（グループ・名前・メモが同じ）がある行のID。
  // 「追加済み」として出し、選べない（同じものを2つ足さない）
  addedIds: ReadonlySet<number>;
  // D-284：グループの見出しのない「最近買ったもの」で、名前もメモも同じ行を見分けるために添えるグループ名
  groupNames: ReadonlyMap<number, string>;
};

/**
 * D-273（利用者が案から選んだ）：「最近買ったもの」に並べる、1回だけチェックした項目（1つ前のチェックの日時がない）。
 * 前回のチェックが新しい順に20件まで。同じ日時ならリストの順のまま。2回目のチェックで1つ前の日時が入ると、
 * ここから外れて定番（usualSections）へ移る。渡す項目は usualSections と同じ。
 * D-284：見分けのつかない同じ項目は、最後にチェックした1行にまとめる。20件を選んだ後に、同じ名前（メモ・グループが
 * 違うもの）を新しいほうの隣に寄せる。グループの見出しのない並びなので、グループが違っても寄せる
 */
export function recentPurchases(items: PackingListItem[]): PackingListItem[] {
  const newestFirst = items
    .flatMap((item) =>
      item.last_checked_at !== null && item.previous_checked_at === null
        ? [{ item, at: Date.parse(item.last_checked_at) }]
        : [],
    )
    .sort((a, b) => b.at - a.at)
    .map(({ item }) => item);
  return gatherSame(
    mergeSameItems(newestFirst).slice(0, RECENT_PURCHASES_MAX),
    (item) => purchaseKey(item.name),
  );
}

/**
 * D-270（利用者の指示）：「いつもの」に並べる、2回以上チェックした項目（1つ前のチェックの日時がある＝チェックの履歴が2件以上）。
 * リストと同じ順（名前付きグループの順、その中は項目の順、未分類は最後）にする。SC-07 の displayOrder と同じく、
 * 画面が持つ配列の順をそのまま使う。渡すのは reusableItems を通した項目と、隠したものも含むグループ。
 * 隠した項目（D-285）も、隠したグループの中の項目（D-293）も入れる（選ぶと再表示して戻す）。
 * 今チェックが外れている項目（今日のリストにある）も、「追加済み」として出すので残す。
 * D-284：グループの中で、見分けのつかない同じ項目は最後にチェックした1行にまとめ、同じ名前（メモが違うもの）は
 * 最初に出た位置の隣に寄せる。グループをまたいでは寄せない（グループの順を優先する）
 */
export function usualSections(
  groups: PackingListGroup[],
  items: PackingListItem[],
): UsualSection[] {
  const checkedBefore = items.filter(
    (item) =>
      item.last_checked_at !== null && item.previous_checked_at !== null,
  );
  const groupIds = new Set(groups.map((group) => group.id));
  const sections: UsualSection[] = groups.map((group) => ({
    key: `group-${group.id}`,
    name: group.name,
    items: checkedBefore.filter((item) => item.group_id === group.id),
  }));
  sections.push({
    key: "loose",
    name: null,
    items: checkedBefore.filter(
      (item) => item.group_id === null || !groupIds.has(item.group_id),
    ),
  });
  return sections
    .filter((section) => section.items.length > 0)
    .map((section) => ({
      ...section,
      items: gatherSame(mergeSameItems(section.items), sameNameKey),
    }));
}

/**
 * D-278：このリストの買い足し候補（20件まで）。「いつもの」のいちばん上と、リストの上の行（SC-07-30、D-279）で
 * 同じものを使う（上の行は、ここから隠した項目と見送った項目を除く。restockBar.ts）。
 * 渡すのは usualShopping と同じ、reusableItems を通した項目と、隠したものも含むグループ
 */
export function restockOf(
  groups: PackingListGroup[],
  items: PackingListItem[],
  // 日本時間の今日（tokyoDayKey の形）
  todayKey: string,
): PackingListItem[] {
  const groupIds = new Set(groups.map((group) => group.id));
  const inListOrder = [
    ...groups.flatMap((group) =>
      items.filter((item) => item.group_id === group.id),
    ),
    ...items.filter(
      (item) => item.group_id === null || !groupIds.has(item.group_id),
    ),
  ];
  // D-293（利用者の指示）：買い足し候補には、隠したグループの中の項目を出さない（グループごと今は要らないとしたもの）。
  // 項目だけを隠したものは出す（D-285）
  const hiddenGroupIds = new Set(
    groups.filter((group) => group.is_hidden).map((group) => group.id),
  );
  return restockCandidates(
    inListOrder.filter(
      (item) => item.group_id === null || !hiddenGroupIds.has(item.group_id),
    ),
    todayKey,
  );
}

/**
 * D-270・D-273・D-278：「いつもの」のタブに出す、買い足し候補・定番・「最近買ったもの」。
 * 買い足し候補に出した項目は、同じものが2か所に並ばないよう、下の定番・「最近買ったもの」から除く
 * （見分けのつかない同じ項目も除く、D-284）。出す件数の上限（20件）を超えた候補は、今までどおり定番に残る
 */
export function usualShopping(
  groups: PackingListGroup[],
  items: PackingListItem[],
  // 日本時間の今日（tokyoDayKey の形）
  todayKey: string,
  // D-279：リストの上の行のために、同じ groups・items・todayKey でもう選んであれば渡す（2回選ばない）
  restock: PackingListItem[] = restockOf(groups, items, todayKey),
): UsualShopping {
  const restockKeys = new Set(restock.map(sameItemKey));
  const rest = items.filter((item) => !restockKeys.has(sameItemKey(item)));
  const sections = usualSections(groups, rest);
  const recent = recentPurchases(rest);
  // 今日のリストにある項目。チェックの履歴がない（足したばかりの）項目も数える。隠した項目は数えない（D-285）
  const inList = new Set(items.filter(isOnList).map(sameItemKey));
  return {
    restock,
    sections,
    recent,
    addedIds: new Set(
      [...sections.flatMap((section) => section.items), ...recent]
        .filter((item) => inList.has(sameItemKey(item)))
        .map((item) => item.id),
    ),
    groupNames: groupNamesToTell(groups, recent),
  };
}

// 名前もメモも同じ行が並ぶとき（グループだけが違う）に、その行へ添えるグループ名。グループの外の項目には添えない
function groupNamesToTell(
  groups: PackingListGroup[],
  rows: PackingListItem[],
): Map<number, string> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = sameLabelKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const names = new Map(groups.map((group) => [group.id, group.name]));
  const told = new Map<number, string>();
  for (const row of rows) {
    const name = row.group_id === null ? undefined : names.get(row.group_id);
    if (name !== undefined && (counts.get(sameLabelKey(row)) ?? 0) > 1) {
      told.set(row.id, name);
    }
  }
  return told;
}

// 「いつもの」で選んだ項目。選んだ後に変わったかを比べるため、選んだときの状態も覚える
export type UsualSelection = {
  id: number;
  lastCheckedAt: string | null;
  // D-285・D-293：隠した項目（グループごと隠したものも）として選んだか（「追加」で再表示もする）
  hidden: boolean;
  // 買い足し候補として選んだか
  restock: boolean;
};

/**
 * D-270・D-278：選んだ項目のうち、今も追加してよいもののID（選んだ順）。開いている間にほかのメンバーが先に
 * リストへ戻した（「追加済み」）・買った（前回のチェックが新しくなった）・消した項目は外し、二重に買わないようにする。
 * 見分けのつかない同じ項目が足された・行の代表が替わったときも外す（D-284）。
 * 選んだ後に隠された・再表示された項目も外す（D-285。ほかのメンバーが隠したものを、気づかずに戻さない）。
 * 買い足し候補として選んだ項目は、候補でなくなったとき（同じ商品＝名前とメモが同じ項目が足された・買われた）も外す。
 * 自分のチェックの保存で、端末の時刻が保存できた日時に替わっただけなら同じチェック（savedCheckedAt）。
 * 時間の幅では比べない（D-280。幅があると、その間のほかの人の購入を見落とす）
 */
export function selectedUsualIds(
  usual: UsualShopping,
  selections: UsualSelection[],
): number[] {
  const restockIds = new Set(usual.restock.map((item) => item.id));
  const rows = new Map(usualRows(usual).map((item) => [item.id, item]));
  return selections.flatMap(({ id, lastCheckedAt, hidden, restock }) => {
    const item = rows.get(id);
    if (
      !item ||
      usual.addedIds.has(id) ||
      item.is_hidden !== hidden ||
      (restock && !restockIds.has(id))
    ) {
      return [];
    }
    return isSameCheck(
      savedCheckedAt(id, item.last_checked_at),
      savedCheckedAt(id, lastCheckedAt),
    )
      ? [id]
      : [];
  });
}

/** 「いつもの」のタブに出すすべての項目 */
export function usualRows(usual: UsualShopping): PackingListItem[] {
  return [
    ...usual.restock,
    ...usual.sections.flatMap((section) => section.items),
    ...usual.recent,
  ];
}

/**
 * D-280：選んだ項目のIDから、保存できなかったチェック（付けたばかりで、送る前に選んだ項目）を除く。
 * そのチェックは Laravel にないので、戻す対象にしない。チェックの保存を待ってから呼ぶ（waitForItemSaves）
 */
export function withoutFailedChecks(
  selections: UsualSelection[],
  ids: number[],
): number[] {
  const seen = new Map(
    selections.map(({ id, lastCheckedAt }) => [id, lastCheckedAt]),
  );
  return ids.filter((id) => !isFailedCheck(id, seen.get(id) ?? null));
}

/**
 * D-280：選んだ項目（ids と同じ順）の、選んだときに見ていた前回のチェックの日時。API-34 に添えて送り、
 * その後にほかのメンバーが買っていた項目を、Laravel が戻さないようにする（画面に届く前の分は、画面では外せない）。
 * 自分のチェックの保存の前に選んだ項目は、保存できた日時を送る。チェックの保存を待ってから呼ぶ（waitForItemSaves）
 */
export function seenCheckedAts(
  selections: UsualSelection[],
  ids: number[],
): (string | null)[] {
  const seen = new Map(
    selections.map(({ id, lastCheckedAt }) => [id, lastCheckedAt]),
  );
  return ids.map((id) => savedCheckedAt(id, seen.get(id) ?? null));
}

/**
 * D-285・D-293：選んだ項目（ids）のうち、隠した項目として選んだもの。API-34 の unhide_item_ids に送り、
 * 再表示して戻す。送らなかった項目が（グループごとでも）隠れていたら、Laravel は何も変えない
 */
export function hiddenSelections(
  selections: UsualSelection[],
  ids: number[],
): number[] {
  const hidden = new Set(
    selections.filter((selection) => selection.hidden).map(({ id }) => id),
  );
  return ids.filter((id) => hidden.has(id));
}

/**
 * D-270・D-280・D-285：「戻す」（API-34 の item_ids）の結果を分ける。項目は画面の今の項目（before。行と同じ名前）で返す。
 * returned：Laravel がこの通信で戻した項目（reused。チェックを外した・再表示した）。「元に戻す」の対象。
 * 戻したかは、画面が見ていた状態ではなく Laravel の答えで決める（画面は古いかもしれない）。
 * hidden：ほかのメンバーが項目かグループを隠していて、Laravel が戻さなかった項目（hiddenIds。API-34 の hidden_item_ids）。
 * グループごと隠れた項目は、項目の is_hidden を見ても分からない（D-293）。
 * bought：見た後に買われていて、Laravel が戻さなかった（チェック済みのまま返した）項目。
 * ほかのメンバーが先に戻していた（今日のリストにある）項目は、どれにも入れない
 */
export function splitReturned<Item extends PackingListItem>(
  before: Item[],
  saved: PackingListItem[],
  reused: ReusedItem[],
  hiddenIds: number[],
): { returned: Item[]; bought: Item[]; hidden: Item[] } {
  const savedById = new Map(saved.map((item) => [item.id, item]));
  const reusedIds = new Set(reused.map(({ id }) => id));
  const returned: Item[] = [];
  const bought: Item[] = [];
  const hidden: Item[] = [];
  for (const item of before) {
    const latest = savedById.get(item.id);
    if (!latest) continue;
    if (reusedIds.has(item.id)) returned.push(item);
    else if (hiddenIds.includes(item.id)) hidden.push(item);
    else if (latest.is_checked) bought.push(item);
  }
  return { returned, bought, hidden };
}

/**
 * D-271・D-280：「戻す」の結果の知らせ。戻した項目と、見た後に買われていて戻さなかった項目を続けて書く。なければ空。
 * 文は利用者が決めた（通知の5秒で読めるよう短くする）。買い物以外のリストでは「購入済み」を「チェック済み」、
 * 「商品」を「項目」と書く（D-287。言葉は reuseWords で渡す）。画面では「戻す」と言わず「追加しました」と書く（D-281。
 * 「戻しました」に「元に戻す」が並ぶと分かりにくいため）。件数は「元に戻す」が効く項目（戻した項目）だけを数える。
 * added は、一緒に足したお気に入り・保存したグループの項目の数（すべて購入済みとは言えないので、件数で書く）。
 * D-285・D-293：ほかのメンバーが隠していて戻さなかった項目（hidden）は、最後に「牛乳は隠されています。」と続ける
 */
export function reuseNotice(
  words: ReuseWords,
  returned: { name: string }[],
  bought: { name: string }[],
  added = 0,
  hidden: { name: string }[] = [],
): string {
  if (hidden.length > 0) {
    const what = hidden.length === 1 ? hidden[0].name : `${hidden.length}件`;
    // 隠れている項目も選んでいたので、「すべて購入済み」とは書かない
    return `${reuseNotice(words, returned, bought, added + hidden.length)}${what}は隠されています。`;
  }
  if (bought.length === 0) {
    if (returned.length === 0) return "";
    const what =
      returned.length === 1
        ? `「${returned[0].name}」`
        : `${returned.length}件`;
    return `${what}を追加しました。`;
  }
  if (bought.length === 1) {
    const only = `${bought[0].name}は${words.done}`;
    return returned.length === 0
      ? only
      : `${returned.length}件を追加しました。${only}`;
  }
  if (returned.length > 0) {
    return `${returned.length}件を追加しました。ほか${bought.length}件は${words.done}`;
  }
  return added > 0 ? `${bought.length}件は${words.done}` : words.allDone;
}

/**
 * SC-22-12・D-307：写真から足した結果の知らせ。added は新しく足した項目の数。今ある項目だけを使ったときは、reuseNotice と同じ文。
 * 新しい項目もあれば合わせた件数で書く（「元に戻す」が効く件数は、ボタンに「リストにあった3件を元に戻す」と書く）
 */
export function photoAddedNotice(
  words: ReuseWords,
  added: number,
  returned: { name: string }[],
  bought: { name: string }[],
  hidden: { name: string }[],
): string {
  if (added === 0) return reuseNotice(words, returned, bought, 0, hidden);
  return `${added + returned.length}件を追加しました。${reuseNotice(words, [], bought, added, hidden)}`;
}

// どちらも API が返した日時（savedCheckedAt を通した後）。同じ時刻かを、幅を持たせずに比べる
function isSameCheck(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return Date.parse(a) === Date.parse(b);
}
