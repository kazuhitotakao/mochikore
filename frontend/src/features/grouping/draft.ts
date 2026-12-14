import type { GroupCheckMode, GroupingState } from "@/types/api";

// SC-09 グループ整理の下書き（D-59・D-113）。構成・順番・所属と、グループごとのチェックの動き（D-122）、
// 項目の全体の順番（D-180）、消した項目（D-186）を持ち、画面を離れるときにまとめて保存する

export type DraftGroup = {
  key: string;
  id: number | null;
  name: string;
  checkMode: GroupCheckMode;
  // D-236：「自分だけ」のグループ。ほかのメンバーの下書きには、はじめから入らない
  isPrivate: boolean;
};
export type Draft = {
  groups: DraftGroup[];
  // 持ち物ID → 所属するグループの key。null は未分類
  assignment: Record<number, string | null>;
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
  return {
    groups: state.groups.map((group) => ({
      key: groupKey(group.id),
      id: group.id,
      name: group.name,
      checkMode: group.check_mode,
      isPrivate: group.is_private,
    })),
    assignment: Object.fromEntries(
      state.items.map((item) => [
        item.id,
        item.group_id === null ? null : groupKey(item.group_id),
      ]),
    ),
    // API-29 の items は全体の順番（sort_order ASC、id ASC）
    order: state.items.map((item) => item.id),
    deleted: [],
  };
}

export function sameDraft(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// D-186：項目を下書きで消す（選んで「削除」・丸の「削除」で中の項目ごと）。
// 今ある項目は deleted に入れて保存で消し、この画面で足した項目（D-183）は所属・順番から外すだけ
export function withoutItems(draft: Draft, ids: readonly number[]): Draft {
  const removing = new Set(ids);
  return {
    ...draft,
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
 *   （設定は、後から保存する自分のものにする）。D-236：共有の設定も、自分が変えたものは自分の設定にする。
 *   同じ名前でも、みんなで共有と自分だけはまとめない（名前はそれぞれの中で比べるため）。
 *   ほかのメンバーが自分だけにしたグループは、最新に入らないので、消されたグループと同じく消す
 * - 順番：自分が並べ替えていなければ最新の順番、並べ替えていれば自分の順番（ほかの人が足した分は最後）
 * - 所属：自分が移した持ち物は自分の移し先、そうでなければ最新の所属。足された持ち物は最新の所属で入れ、
 *   消された持ち物は外す。同じ持ち物を2人が別のグループへ移したときは、後から保存する人（自分）が優先になる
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
          candidate.isPrivate === group.isPrivate &&
          !baseKeys.has(candidate.key) &&
          !draftKeys.has(candidate.key) &&
          !takenKeys.has(candidate.key),
      );
      if (twin) {
        mergedKeys.set(group.key, twin.key);
        takenKeys.add(twin.key);
        kept.push({ ...twin, checkMode: group.checkMode });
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
    const modeChangedByMe =
      before !== undefined && before.checkMode !== group.checkMode;
    const privacyChangedByMe =
      before !== undefined && before.isPrivate !== group.isPrivate;
    takenKeys.add(group.key);
    kept.push({
      ...theirs,
      name: renamedByMe ? group.name : theirs.name,
      checkMode: modeChangedByMe ? group.checkMode : theirs.checkMode,
      isPrivate: privacyChangedByMe ? group.isPrivate : theirs.isPrivate,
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

  // 5. 項目の順番
  const latestItemOrder = latest.order.filter((id) => !deletedIds.has(id));
  const mine = draft.order.filter((id) => latestIds.has(id) || isAddedItem(id));
  const mineIds = new Set(mine);
  const order = itemsReorderedByMe(draft, base)
    ? [...mine, ...latestItemOrder.filter((id) => !mineIds.has(id))]
    : withAddedItems(latestItemOrder, draft.order);

  return { groups, assignment, order, deleted };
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
