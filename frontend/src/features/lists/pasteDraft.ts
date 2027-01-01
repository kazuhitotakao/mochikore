import {
  UNGROUPED_NAME,
  type PasteItemInput,
  type PasteRow,
} from "./pasteText";
import {
  mapItems,
  updateGroup,
  type PreviewDraft,
  type PreviewGroup,
  type PreviewItem,
} from "./previewDraft";

// まとめて追加のプレビュー（SC-07-26）が持つ中身。並びの形と直し方は、写真の読み取りの確認画面（SC-22-7）と
// 共有する（previewDraft）

export type PasteItem = PreviewItem & {
  // 100文字で切ったか（D-143）
  truncated: boolean;
  // D-163：行の頭にチェック済みの印があったか
  checked: boolean;
};

export type PasteGroup = PreviewGroup<PasteItem> & { truncated: boolean };

export type PasteDraft = PreviewDraft<PasteItem, PasteGroup>;

/**
 * 読み取った行をプレビューの形にする。最初の見出しより前と「未分類」の見出しの後の項目はグループに入れない。
 * 同じ見出しが2回出たら1つのグループにまとめる（送る中の同名は V-34 で断られるため）。
 * D-247（利用者が案から選んだ）：グループの中の追加欄に貼り付けたときは、そのグループの名前を intoGroupName に渡す。
 * 最初の見出しより前の項目はそのグループに入れる（同じ名前の見出しの後の項目も、同じグループにまとまる）
 */
export function draftFromRows(
  rows: readonly PasteRow[],
  intoGroupName?: string,
): PasteDraft {
  const draft: PasteDraft = { groups: [], ungrouped: [] };
  let current: PasteGroup | null = null;
  if (intoGroupName !== undefined) {
    // 行の番号（1から）と重ならない番号にする
    current = {
      id: rows.length + 1,
      name: intoGroupName,
      truncated: false,
      items: [],
    };
    draft.groups.push(current);
  }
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

export function renameItem(
  draft: PasteDraft,
  itemId: number,
  name: string,
): PasteDraft {
  return mapItems(draft, (item) =>
    item.id === itemId ? { ...item, name, truncated: false } : item,
  );
}

export function renameGroup(
  draft: PasteDraft,
  groupId: number,
  name: string,
): PasteDraft {
  return updateGroup(draft, groupId, (group) => ({
    ...group,
    name,
    truncated: false,
  }));
}

/** 「グループにする」で、項目から作る空のグループ */
export function groupFromItem(item: PasteItem): PasteGroup {
  return {
    id: item.id,
    name: item.name,
    truncated: item.truncated,
    items: [],
  };
}

/** 「項目にする」で、見出しから作る項目（チェックは引き継がない） */
export function itemFromGroup(group: PasteGroup): PasteItem {
  return {
    id: group.id,
    name: group.name,
    truncated: group.truncated,
    checked: false,
  };
}
