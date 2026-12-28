import { arrayMove } from "@dnd-kit/sortable";
import type { GroupingState } from "@/types/api";

// SC-09 グループ整理の下書き（D-59・D-113）。構成・順番・所属と、
// 項目の全体の順番（D-180）、消した項目（D-186）を持ち、画面を離れるときにまとめて保存する

export type DraftGroup = {
  key: string;
  id: number | null;
  name: string;
};
export type Draft = {
  groups: DraftGroup[];
  // 持ち物ID → 所属するグループの key。null は未分類
  assignment: Record<number, string | null>;
  // D-295：未分類の持ち物ID → SC-07 で、どのグループのすぐ上に出すか（グループの key）。いちばん下の未分類は入れない。
  // この画面の未分類の欄は1つのままで、SC-07 の上から下への順に並べる（arrangedDraft）
  above: Record<number, string>;
  // D-180：全有効持ち物のIDを全体の順番で（チェック済みで隠したものも入れる）。丸の中はこれをグループごとに絞って並べる（D-60）
  order: number[];
  // D-186：この画面で消した、今ある項目のID（消した順）。所属・順番からは外し、保存（API-30 の deleted_item_ids）で消す。
  // この画面で足した項目（D-183）を消したときは、所属・順番から外すだけで、ここには入れない
  deleted: number[];
};

// D-183：この画面で足した項目（保存前）は、仮のID（負の数）で所属・順番に入れ、今ある項目と同じく動かす・元に戻す。
// 名前は下書きの外に持つ（足した後は変えないので、元に戻しても名前は要らなくならない）
export function isAddedItem(id: number): boolean {
  return id < 0;
}

// D-183：保存（API-30）で、足した項目を示す key（new_items の key、item_ids の中の文字）
export function addedItemKey(id: number): string {
  return `n${-id}`;
}

// 既存のグループは IDから key を作る。新しいグループは new1・new2…（06_API一覧「キーと削除の意味」）
export function groupKey(id: number): string {
  return `g${id}`;
}

export function draftFrom(state: GroupingState): Draft {
  return arrangedDraft({
    groups: state.groups.map((group) => ({
      key: groupKey(group.id),
      id: group.id,
      name: group.name,
    })),
    assignment: Object.fromEntries(
      state.items.map((item) => [
        item.id,
        item.group_id === null ? null : groupKey(item.group_id),
      ]),
    ),
    above: Object.fromEntries(
      state.items.flatMap((item) =>
        item.group_id === null && item.above_group_id !== null
          ? [[item.id, groupKey(item.above_group_id)]]
          : [],
      ),
    ),
    // API-29 の items は全体の順番（sort_order ASC、id ASC）
    order: state.items.map((item) => item.id),
    deleted: [],
  });
}

/**
 * D-295：未分類の項目の順番を、SC-07 の上から下への順（どのグループの上か、同じ場所の中は今の順番）にそろえた下書き。
 * グループの中の項目の位置は変えない。Laravel の UngroupedPlacementService::arrange と同じ
 */
export function arrangedDraft(draft: Draft): Draft {
  const positions = new Map(
    draft.groups.map((group, index) => [group.key, index]),
  );
  const positionOf = (id: number) =>
    positions.get(draft.above[id] ?? "") ?? draft.groups.length;
  const isUngrouped = (id: number) => (draft.assignment[id] ?? null) === null;
  const arranged = draft.order
    .filter(isUngrouped)
    .sort((a, b) => positionOf(a) - positionOf(b));
  let next = 0;
  return {
    ...draft,
    order: draft.order.map((id) => (isUngrouped(id) ? arranged[next++] : id)),
  };
}

// groups の中で、key のグループから下にあって kept に残る最初のグループ（なければ undefined＝いちばん下）
function nextKeptKey(
  groups: readonly DraftGroup[],
  key: string,
  kept: ReadonlySet<string>,
): string | undefined {
  const at = groups.findIndex((group) => group.key === key);
  return at < 0
    ? undefined
    : groups.slice(at).find((group) => kept.has(group.key))?.key;
}

// 未分類の置き場所を place で決め直す（undefined はいちばん下）
function withAbove(
  draft: Draft,
  place: (key: string, id: number) => string | undefined,
): Record<number, string> {
  return Object.fromEntries(
    Object.entries(draft.above).flatMap(([id, key]) => {
      const placed = place(key, Number(id));
      return placed === undefined ? [] : [[Number(id), placed]];
    }),
  );
}

/** D-295：グループを1つ外した下書き。上に置いた未分類の項目は、次のグループの上（なければいちばん下）に残す */
export function withoutGroup(draft: Draft, key: string): Draft {
  const groups = draft.groups.filter((group) => group.key !== key);
  const kept = new Set(groups.map((group) => group.key));
  return {
    ...draft,
    groups,
    above: withAbove(draft, (above) => nextKeptKey(draft.groups, above, kept)),
  };
}

/**
 * D-98・D-295：丸を from 番目から to 番目へ動かした下書き。番号は出している丸（shownKeys）の中で数え、
 * 隠したグループの位置は動かさない（D-250）。未分類の項目は SC-07 の今の場所に残し、動かしたグループは
 * 次のグループのすぐ上（間に置いた未分類の項目の下）に入れる
 */
export function withGroupMoved(
  draft: Draft,
  shownKeys: readonly string[],
  from: number,
  to: number,
): Draft {
  const shown = new Set(shownKeys);
  const byKey = new Map(draft.groups.map((group) => [group.key, group]));
  const movedKeys = arrayMove([...shownKeys], from, to);
  let next = 0;
  const groups = draft.groups.map((group) =>
    shown.has(group.key) ? (byKey.get(movedKeys[next++]) ?? group) : group,
  );
  const movedKey = shownKeys[from];
  return arrangedDraft({
    ...draft,
    groups,
    above: withAbove(draft, (key) => {
      let place = nextKeptKey(draft.groups, key, shown);
      if (place === movedKey) place = shownKeys[from + 1];
      if (place !== undefined && place === movedKeys[to + 1]) place = movedKey;
      return nextKeptKey(groups, key, shown) === place ? key : place;
    }),
  });
}

export function sameDraft(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// 保存（API-30）で送る、項目の所属と未分類の置き場所（D-295。グループの中の項目には付けない）
export function placeInDraft(
  draft: Draft,
  id: number,
): { group_key: string } | { group_key: null; above_group_key: string | null } {
  const key = draft.assignment[id] ?? null;
  return key === null
    ? { group_key: null, above_group_key: draft.above[id] ?? null }
    : { group_key: key };
}

// D-186：項目を下書きで消す（選んで「削除」・丸の「削除」で中の項目ごと）。
// 今ある項目は deleted に入れて保存で消し、この画面で足した項目（D-183）は所属・順番から外すだけ
export function withoutItems(draft: Draft, ids: readonly number[]): Draft {
  const removing = new Set(ids);
  return {
    ...draft,
    above: withAbove(draft, (key, id) => (removing.has(id) ? undefined : key)),
    assignment: Object.fromEntries(
      Object.entries(draft.assignment).filter(
        ([itemId]) => !removing.has(Number(itemId)),
      ),
    ),
    order: draft.order.filter((itemId) => !removing.has(itemId)),
    deleted: [
      ...draft.deleted,
      ...ids.filter((itemId) => !isAddedItem(itemId)),
    ],
  };
}

/**
 * F-35・D-119：共同編集で、ほかのメンバーの変更を自分の下書きへ取り込む。
 * base は下書きを始めたとき（前に取り込んだとき）の保存済みの内容、latest は今の保存済みの内容。
 * 自分が変えたところ（base と違うところ）は残し、変えていないところは latest に合わせる。
 *
 * - グループ：ほかの人が消したグループは消す。自分が名前を変えたものは自分の名前、そうでなければ最新の名前。
 *   チェックの動き（D-122）も同じく、自分が変えたものは自分の設定、そうでなければ最新の設定。
 *   ほかの人が足したグループは足す。自分が足したグループと同じ名前を、ほかの人も足していたら1つにまとめる
 *   （設定は、後から保存する自分のものにする）
 * - 順番：自分が並べ替えていなければ最新の順番、並べ替えていれば自分の順番（ほかの人が足した分は最後）
 * - 所属：自分が移した持ち物は自分の移し先、そうでなければ最新の所属。足された持ち物は最新の所属で入れ、
 *   消された持ち物は外す。同じ持ち物を2人が別のグループへ移したときは、後から保存する人（自分）が優先になる
 * - 未分類の置き場所（D-295）：自分が移した・置き場所を変えた項目は自分の場所、そうでなければ最新の場所。
 *   すぐ下のグループが消えていたら、次に残るグループの上（なければいちばん下）にする
 * - 項目の順番（D-180）：自分が並べ替えていなければ最新の順番、並べ替えていれば自分の順番（ほかの人が足した持ち物は最後、
 *   消された持ち物は外す）。グループの順番と同じ決め方
 * - 自分が足した項目（D-183、保存前）：所属は自分の下書きのまま（入れたグループをほかの人が消していたら未分類）。
 *   順番は、自分の下書きですぐ前にあった項目の後ろに入れる
 * - 自分が消した項目（D-186、保存前）：最新にあれば消したまま（所属・順番に戻さない）。ほかの人もすでに消していたら、もう消さない。
 *   自分が中の項目ごと消したグループへ、ほかの人が後から入れた項目は消さず、ほかの消えたグループと同じく未分類にする（本人が知らない項目を消さない）
 */
export function rebaseDraft(draft: Draft, base: Draft, latest: Draft): Draft {
  const baseKeys = new Set(base.groups.map((group) => group.key));
  const baseByKey = new Map(base.groups.map((group) => [group.key, group]));
  const latestByKey = new Map(latest.groups.map((group) => [group.key, group]));
  const draftKeys = new Set(draft.groups.map((group) => group.key));
  // 自分が足したグループの key → まとめた先（ほかの人が同じ名前で足したグループ）の key
  const mergedKeys = new Map<string, string>();
  const takenKeys = new Set<string>();

  // 1. 自分の下書きにあるグループを、最新の内容に合わせる
  const kept: DraftGroup[] = [];
  for (const group of draft.groups) {
    if (group.id === null) {
      const twin = latest.groups.find(
        (candidate) =>
          candidate.name === group.name &&
          !baseKeys.has(candidate.key) &&
          !draftKeys.has(candidate.key) &&
          !takenKeys.has(candidate.key),
      );
      if (twin) {
        mergedKeys.set(group.key, twin.key);
        takenKeys.add(twin.key);
        kept.push(twin);
      } else {
        kept.push(group);
      }
      continue;
    }

    const theirs = latestByKey.get(group.key);
    // ほかの人が消したグループは、自分の下書きからも消す
    if (!theirs) continue;
    const before = baseByKey.get(group.key);
    const renamedByMe = before !== undefined && before.name !== group.name;
    takenKeys.add(group.key);
    kept.push({
      ...theirs,
      name: renamedByMe ? group.name : theirs.name,
    });
  }

  // 2. ほかの人が足したグループ（自分の下書きにも、前の保存済みにもないもの）
  const added = latest.groups.filter(
    (group) => !baseKeys.has(group.key) && !takenKeys.has(group.key),
  );

  // 3. 順番。自分が並べ替えていなければ、最新の順番に合わせる
  const latestOrder = new Map(
    latest.groups.map((group, index) => [group.key, index]),
  );
  const groups = reorderedByMe(draft, base)
    ? [...kept, ...added]
    : [
        ...[...kept, ...added]
          .filter((group) => latestOrder.has(group.key))
          .sort(
            (a, b) =>
              (latestOrder.get(a.key) ?? 0) - (latestOrder.get(b.key) ?? 0),
          ),
        // 自分が足したグループは、今までどおり最後に置く
        ...kept.filter((group) => !latestOrder.has(group.key)),
      ];

  // 4. 所属。最新にある持ち物だけを残す。自分が消した項目は入れない
  const latestIds = new Set(latest.order);
  const deleted = draft.deleted.filter((id) => latestIds.has(id));
  const deletedIds = new Set(deleted);
  const resultKeys = new Set(groups.map((group) => group.key));
  const existing = (key: string | null | undefined): string | null =>
    key != null && resultKeys.has(key) ? key : null;
  const assignment: Record<number, string | null> = {};
  for (const [id, theirs] of Object.entries(latest.assignment)) {
    const itemId = Number(id);
    if (deletedIds.has(itemId)) continue;
    const mine = draft.assignment[itemId];
    const before = base.assignment[itemId];
    const movedByMe =
      mine !== undefined && before !== undefined && mine !== before;
    if (!movedByMe) {
      assignment[itemId] = existing(theirs);
      continue;
    }

    const target = mine === null ? null : (mergedKeys.get(mine) ?? mine);
    // 移し先のグループをほかの人が消していたら、最新の所属に合わせる
    assignment[itemId] =
      target === null || resultKeys.has(target) ? target : existing(theirs);
  }
  for (const id of draft.order.filter(isAddedItem)) {
    const mine = draft.assignment[id] ?? null;
    assignment[id] = existing(
      mine === null ? null : (mergedKeys.get(mine) ?? mine),
    );
  }

  // 5. 未分類の置き場所（D-295）
  const above: Record<number, string> = {};
  for (const id of Object.keys(assignment).map(Number)) {
    if (assignment[id] !== null) continue;
    const placedByMe =
      isAddedItem(id) ||
      (draft.assignment[id] === null &&
        (base.assignment[id] !== null || draft.above[id] !== base.above[id]));
    const source = placedByMe ? draft : latest;
    // 自分・ほかの人が移したグループが消えて未分類になった項目は、いちばん下に置く
    if ((source.assignment[id] ?? null) !== null) continue;
    const key = source.above[id];
    if (key === undefined) continue;
    const merged = mergedKeys.get(key) ?? key;
    const placed = resultKeys.has(merged)
      ? merged
      : nextKeptKey(source.groups, key, resultKeys);
    if (placed !== undefined) above[id] = placed;
  }

  // 6. 項目の順番
  const latestItemOrder = latest.order.filter((id) => !deletedIds.has(id));
  const mine = draft.order.filter((id) => latestIds.has(id) || isAddedItem(id));
  const mineIds = new Set(mine);
  const order = itemsReorderedByMe(draft, base)
    ? [...mine, ...latestItemOrder.filter((id) => !mineIds.has(id))]
    : withAddedItems(latestItemOrder, draft.order);

  return arrangedDraft({ groups, assignment, above, order, deleted });
}

/**
 * D-183：最新の順番に、自分が足した項目（保存前）を入れる。自分の下書きですぐ前にあった項目（最新にあるもの・
 * 先に入れた足した項目）の後ろに入れ、前に何もなければ先頭に入れる。グループの中では、足したときと同じ項目の後ろに並ぶ
 */
function withAddedItems(latestOrder: number[], draftOrder: number[]): number[] {
  const order = [...latestOrder];
  const placed = new Set(latestOrder);
  let previous: number | null = null;
  for (const id of draftOrder) {
    if (isAddedItem(id)) {
      order.splice(previous === null ? 0 : order.indexOf(previous) + 1, 0, id);
      placed.add(id);
    } else if (!placed.has(id)) {
      continue;
    }
    previous = id;
  }
  return order;
}

/**
 * D-180：自分が項目の順番を変えたか。前の保存済みにもある持ち物の並びが変わっているとき。
 * 別のグループへ移しただけで全体の順番が変わらなければ、並べ替えたことにしない
 */
function itemsReorderedByMe(draft: Draft, base: Draft): boolean {
  const baseIds = new Set(base.order);
  const draftIds = new Set(draft.order);
  const mineOrder = draft.order.filter((id) => baseIds.has(id));
  const baseOrder = base.order.filter((id) => draftIds.has(id));
  return mineOrder.join(",") !== baseOrder.join(",");
}

/**
 * 自分がグループの順番を変えたか。前の保存済みにもあるグループの並びが変わっているか、
 * 自分が足したグループを最後以外に置いているとき。
 */
function reorderedByMe(draft: Draft, base: Draft): boolean {
  const baseKeys = new Set(base.groups.map((group) => group.key));
  const draftKeys = new Set(draft.groups.map((group) => group.key));
  const mineOrder = draft.groups
    .filter((group) => baseKeys.has(group.key))
    .map((group) => group.key);
  const baseOrder = base.groups
    .filter((group) => draftKeys.has(group.key))
    .map((group) => group.key);
  if (mineOrder.join("\n") !== baseOrder.join("\n")) return true;

  // 自分が足したグループ（前の保存済みにないもの）の後ろに、前からあるグループが並んでいるか
  const firstNew = draft.groups.findIndex((group) => !baseKeys.has(group.key));
  return (
    firstNew !== -1 &&
    draft.groups.slice(firstNew).some((group) => baseKeys.has(group.key))
  );
}

/**
 * 「元に戻す」「やり直す」の履歴にも同じ取り込みを行い、取り込んだ結果が隣と同じになった分は捨てる
 * （押しても何も変わらない段を残さない）。
 */
export function rebaseHistory(
  history: { past: Draft[]; future: Draft[] },
  current: Draft,
  rebase: (draft: Draft) => Draft,
): { past: Draft[]; future: Draft[] } {
  const past: Draft[] = [];
  for (const step of history.past.map(rebase)) {
    if (past.length === 0 || !sameDraft(past[past.length - 1], step)) {
      past.push(step);
    }
  }
  while (past.length > 0 && sameDraft(past[past.length - 1], current)) {
    past.pop();
  }

  const future: Draft[] = [];
  let previous = current;
  for (const step of history.future.map(rebase)) {
    if (!sameDraft(previous, step)) {
      future.push(step);
      previous = step;
    }
  }

  return { past, future };
}
