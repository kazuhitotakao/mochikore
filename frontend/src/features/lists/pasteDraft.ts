import { arrayMove } from "@dnd-kit/sortable";
import {
  UNGROUPED_NAME,
  type PasteItemInput,
  type PasteRow,
} from "./pasteText";

// D-165（利用者が案から選んだ）：まとめて追加のプレビュー（SC-07-26）は、SC-07 と同じ形で持つ。
// グループが上、グループに入れない項目は下にまとめる（追加した後の SC-07 と同じ並び）。
// 貼った文の位置ではなく、どのグループに入っているかで所属を決めるので、長押しで動かす・重ねてグループにする操作が使える。

export type PasteItem = {
  // 行を見分ける番号（読み取った行の順番。1から）。並べ替え（dnd-kit）の ID にも使う
  id: number;
  name: string;
  // 100文字で切ったか（D-143）
  truncated: boolean;
  // D-163：行の頭にチェック済みの印があったか
  checked: boolean;
};

export type PasteGroup = {
  // 見出しの行の番号。項目の番号と重ならない（重ねてグループにしたときは、重ねられた項目の番号を引き継ぐ）
  id: number;
  name: string;
  truncated: boolean;
  items: PasteItem[];
};

export type PasteDraft = {
  groups: PasteGroup[];
  // グループに入れない項目（SC-07 の未分類と同じく、いちばん下）
  ungrouped: PasteItem[];
};

/**
 * 読み取った行をプレビューの形にする。最初の見出しより前と「未分類」の見出しの後の項目はグループに入れない。
 * 同じ見出しが2回出たら1つのグループにまとめる（送る中の同名は V-34 で断られるため）
 */
export function draftFromRows(rows: readonly PasteRow[]): PasteDraft {
  const draft: PasteDraft = { groups: [], ungrouped: [] };
  let current: PasteGroup | null = null;
  for (const [index, row] of rows.entries()) {
    // dnd-kit は 0 の ID をうまく扱えないので、1から数える
    const id = index + 1;
    if (row.kind === "group") {
      current =
        row.name === UNGROUPED_NAME
          ? null
          : (draft.groups.find((group) => group.name === row.name) ?? null);
      if (row.name !== UNGROUPED_NAME && current === null) {
        current = { id, name: row.name, truncated: row.truncated, items: [] };
        draft.groups.push(current);
      }
      continue;
    }
    const item = {
      id,
      name: row.name,
      truncated: row.truncated,
      checked: row.checked,
    };
    if (current === null) draft.ungrouped.push(item);
    else current.items.push(item);
  }
  return draft;
}

/** D-163：keepChecks のときだけ、行の頭のチェック済みの印をチェック状態として送る。引き継がないときは全部 false */
export function toPastePayload(
  draft: PasteDraft,
  keepChecks: boolean,
): {
  items: PasteItemInput[];
  groups: { name: string; items: PasteItemInput[] }[];
} {
  const input = (item: PasteItem): PasteItemInput => ({
    name: item.name,
    is_checked: keepChecks && item.checked,
  });
  return {
    items: draft.ungrouped.map(input),
    groups: draft.groups.map((group) => ({
      name: group.name,
      items: group.items.map(input),
    })),
  };
}

export function allItems(draft: PasteDraft): PasteItem[] {
  return [...draft.groups.flatMap((group) => group.items), ...draft.ungrouped];
}

/** 項目が入っているグループの番号（グループなしは null）。見つからなければ undefined */
export function groupOfItem(
  draft: PasteDraft,
  itemId: number,
): number | null | undefined {
  if (draft.ungrouped.some((item) => item.id === itemId)) return null;
  return draft.groups.find((group) =>
    group.items.some((item) => item.id === itemId),
  )?.id;
}

// 項目からグループを作ったときに、送れる形へ直す。
// 「未分類」の名前のグループは作れない（V-14）ので、中の項目をグループなしへ移す。同じ名前のグループは1つにまとめる
function normalized(draft: PasteDraft): PasteDraft {
  const groups: PasteGroup[] = [];
  const ungrouped = [...draft.ungrouped];
  for (const group of draft.groups) {
    if (group.name === UNGROUPED_NAME) {
      ungrouped.push(...group.items);
      continue;
    }
    const index = groups.findIndex((kept) => kept.name === group.name);
    if (index < 0) groups.push(group);
    else
      groups[index] = {
        ...groups[index],
        items: [...groups[index].items, ...group.items],
      };
  }
  return { groups, ungrouped };
}

function withoutItem(draft: PasteDraft, itemId: number): PasteDraft {
  return {
    groups: draft.groups.map((group) =>
      group.items.some((item) => item.id === itemId)
        ? { ...group, items: group.items.filter((item) => item.id !== itemId) }
        : group,
    ),
    ungrouped: draft.ungrouped.filter((item) => item.id !== itemId),
  };
}

function findItem(draft: PasteDraft, itemId: number): PasteItem | undefined {
  return allItems(draft).find((item) => item.id === itemId);
}

export function removeItem(draft: PasteDraft, itemId: number): PasteDraft {
  return withoutItem(draft, itemId);
}

export function renameItem(
  draft: PasteDraft,
  itemId: number,
  name: string,
): PasteDraft {
  const rename = (item: PasteItem) =>
    item.id === itemId ? { ...item, name, truncated: false } : item;
  return {
    groups: draft.groups.map((group) => ({
      ...group,
      items: group.items.map(rename),
    })),
    ungrouped: draft.ungrouped.map(rename),
  };
}

/** 名前は入力欄が確かめてから渡す（空・「未分類」・プレビューのほかのグループと同じ名前にはしない、V-14） */
export function renameGroup(
  draft: PasteDraft,
  groupId: number,
  name: string,
): PasteDraft {
  return {
    ...draft,
    groups: draft.groups.map((group) =>
      group.id === groupId ? { ...group, name, truncated: false } : group,
    ),
  };
}

/**
 * 「グループにする」。その項目を見出しにし、同じ所（グループかグループなし）でその下に続く項目を中に入れる
 * （「衣類:」のように見出しと読めなかった行を、1回で見出しに直せるように、D-161）。
 * グループの中から作ったらそのグループのすぐ下、グループなしから作ったらグループの最後（グループなしのすぐ上）に置く
 */
export function makeGroup(draft: PasteDraft, itemId: number): PasteDraft {
  const from = groupOfItem(draft, itemId);
  if (from === undefined) return draft;
  const section =
    from === null
      ? draft.ungrouped
      : (draft.groups.find((group) => group.id === from)?.items ?? []);
  const index = section.findIndex((item) => item.id === itemId);
  const item = section[index];
  // 「未分類」の名前のグループは作れない（V-14）。画面ではこの名前の項目に「グループにする」を出さない
  if (item.name === UNGROUPED_NAME) return draft;
  const created: PasteGroup = {
    id: item.id,
    name: item.name,
    truncated: item.truncated,
    items: section.slice(index + 1),
  };
  const kept = section.slice(0, index);
  if (from === null) {
    return normalized({
      groups: [...draft.groups, created],
      ungrouped: kept,
    });
  }
  return normalized({
    ...draft,
    groups: draft.groups.flatMap((group) =>
      group.id === from ? [{ ...group, items: kept }, created] : [group],
    ),
  });
}

/**
 * 見出しをやめる。mode が "item" なら見出しを項目にし、中の項目と一緒にグループなしの最後へ移す（見出しの項目が先）。
 * "removeAll" なら中の項目ごと外す（D-164・D-165）
 */
export function dropGroup(
  draft: PasteDraft,
  groupId: number,
  mode: "item" | "removeAll",
): PasteDraft {
  const group = draft.groups.find((candidate) => candidate.id === groupId);
  if (!group) return draft;
  const moved =
    mode === "removeAll"
      ? []
      : [
          {
            id: group.id,
            name: group.name,
            truncated: group.truncated,
            checked: false,
          },
          ...group.items,
        ];
  return {
    groups: draft.groups.filter((candidate) => candidate.id !== groupId),
    ungrouped: [...draft.ungrouped, ...moved],
  };
}

/**
 * D-165：グループなしの項目に重ねて離したら、重ねられた項目の名前のグループにし、重ねた項目を中に入れる。
 * 新しいグループはグループの最後（グループなしのすぐ上）に置く（SC-07 の D-111 と同じ）
 */
export function combineItems(
  draft: PasteDraft,
  draggedId: number,
  targetId: number,
): PasteDraft {
  const dragged = findItem(draft, draggedId);
  const target = draft.ungrouped.find((item) => item.id === targetId);
  // 「未分類」の名前のグループは作れない（V-14）ので、その項目には重ねない
  if (!dragged || !target || draggedId === targetId) return draft;
  if (target.name === UNGROUPED_NAME) return draft;
  const rest = withoutItem(withoutItem(draft, draggedId), targetId);
  return normalized({
    groups: [
      ...rest.groups,
      {
        id: target.id,
        name: target.name,
        truncated: target.truncated,
        items: [dragged],
      },
    ],
    ungrouped: rest.ungrouped,
  });
}

/** 項目を、指定したグループ（null はグループなし）の index の位置へ動かす */
export function moveItem(
  draft: PasteDraft,
  itemId: number,
  to: number | null,
  index: number,
): PasteDraft {
  const item = findItem(draft, itemId);
  if (!item) return draft;
  const rest = withoutItem(draft, itemId);
  const insert = (items: PasteItem[]) => {
    const at = Math.max(0, Math.min(index, items.length));
    return [...items.slice(0, at), item, ...items.slice(at)];
  };
  if (to === null) return { ...rest, ungrouped: insert(rest.ungrouped) };
  return {
    ...rest,
    groups: rest.groups.map((group) =>
      group.id === to ? { ...group, items: insert(group.items) } : group,
    ),
  };
}

/** 同じ所（グループかグループなし）の中で、項目を相手の項目の位置へ動かす */
export function reorderItem(
  draft: PasteDraft,
  itemId: number,
  overId: number,
): PasteDraft {
  const reorder = (items: PasteItem[]) => {
    const from = items.findIndex((item) => item.id === itemId);
    const to = items.findIndex((item) => item.id === overId);
    return from < 0 || to < 0 ? items : arrayMove(items, from, to);
  };
  return {
    groups: draft.groups.map((group) => ({
      ...group,
      items: reorder(group.items),
    })),
    ungrouped: reorder(draft.ungrouped),
  };
}

/** グループを、中の項目ごと相手のグループの位置へ動かす */
export function moveGroup(
  draft: PasteDraft,
  groupId: number,
  overId: number,
): PasteDraft {
  const from = draft.groups.findIndex((group) => group.id === groupId);
  const to = draft.groups.findIndex((group) => group.id === overId);
  if (from < 0 || to < 0 || from === to) return draft;
  return { ...draft, groups: arrayMove(draft.groups, from, to) };
}
