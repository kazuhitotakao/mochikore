import type {
  ListSort,
  PackingListDetail,
  PackingListSummary,
} from "@/types/api";
import { listsSeenSince } from "./listSnapshot";
import { shownContents } from "./shownContents";
import { sortLists } from "./listSort";

/**
 * D-198：使い回した自分のリスト一覧（SC-05）に、一覧を読んだ後に見ていたリストの内容（SC-07・SC-20 の最後に見た内容）を重ねる。
 * 名前・カテゴリー・件数・未チェックの数・更新日をそろえ、一覧になかったリスト（作った・コピーした・参加した）は足して、
 * 選んでいる並び順で並べ直す。裏の読み直し（API-05）が届いたら、そちらの内容になる。
 * 公開・共有・共同編集の状態は listPublications が重ねる。
 */
export function withSeenLists(
  lists: PackingListSummary[],
  sort: ListSort,
  readRevision: number,
): PackingListSummary[] {
  const seen = listsSeenSince(readRevision);
  if (seen.size === 0) return lists;
  let changed = false;
  const result = lists.map((card) => {
    const latest = seen.get(card.id);
    if (!latest) return card;
    seen.delete(card.id);
    const next = withContent(card, latest.list, latest.changedAt);
    if (next !== card) changed = true;
    return next;
  });
  for (const { list, changedAt } of seen.values()) {
    result.push(newCard(list, changedAt));
    changed = true;
  }
  return changed ? sortLists(result, sort) : lists;
}

function withContent(
  card: PackingListSummary,
  list: PackingListDetail,
  changedAt: string | null,
): PackingListSummary {
  const counts = countsOf(list);
  const updatedAt = newestOf(card.updated_at, list.updated_at, changedAt);
  if (
    card.title === list.title &&
    card.description === list.description &&
    card.category.id === list.category.id &&
    card.items_count === counts.items_count &&
    card.unchecked_items_count === counts.unchecked_items_count &&
    card.updated_at === updatedAt
  ) {
    return card;
  }
  return {
    ...card,
    title: list.title,
    description: list.description,
    category: list.category,
    ...counts,
    updated_at: updatedAt,
  };
}

// 一覧を読んだ後に作った・コピーした・参加したリスト。手動の並びの位置はまだないので一番上に出る（D-170）
function newCard(
  list: PackingListDetail,
  changedAt: string | null,
): PackingListSummary {
  return {
    id: list.id,
    title: list.title,
    description: list.description,
    category: list.category,
    ...countsOf(list),
    is_public: list.is_public,
    public_list_id: list.public_list_id,
    has_share_link: list.share_token !== null,
    is_owner: list.is_owner,
    member_count: list.member_count,
    is_inviting: list.is_owner && list.invite_token !== null,
    updated_at: newestOf(list.updated_at, changedAt),
    created_at: list.created_at,
    sort_order: null,
    // D-218：作った・参加したばかりのリストはピン留めしていない
    is_pinned: false,
    // D-238：作った・参加したばかりのリストは一覧に出す
    is_hidden: false,
  };
}

// D-187：API-05 と同じく、削除していない項目を数える。
// D-250：未チェックの数は API-05 と同じく、非表示の項目・非表示のグループの項目を数えない
function countsOf(list: PackingListDetail) {
  return {
    items_count: list.items.length,
    unchecked_items_count: shownContents(list.groups, list.items).items.filter(
      (item) => !item.is_checked,
    ).length,
  };
}

function newestOf(first: string, ...rest: (string | null)[]): string {
  let newest = first;
  for (const time of rest) {
    if (time !== null && Date.parse(time) > Date.parse(newest)) newest = time;
  }
  return newest;
}
