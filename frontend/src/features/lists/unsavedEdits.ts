import { useEffect, useEffectEvent, useState } from "react";
import { trimLikeLaravel } from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import type { PackingListItem } from "@/types/api";
import { isNotFound, itemErrorMessage } from "./itemErrors";
import { enqueueItemSave } from "./itemSaveQueue";
import { normalizeMemo } from "./validation";

/** D-150：名前・メモの編集で送る項目。変えた項目だけを、入力したままの文字で持つ（API-11） */
export type ItemEditBody = { name?: string; memo?: string };

/** D-150：確定して、まだ保存できていない名前・メモの編集（保存中・失敗した） */
export type UnsavedEdit = {
  body: ItemEditBody;
  // 失敗したときの理由。null なら保存中
  error: string | null;
};

/** D-150：リストの、まだ保存できていない編集と、削除に失敗した持ち物の理由（持ち物の ID ごと） */
export type UnsavedChanges = {
  edits: ReadonlyMap<number, UnsavedEdit>;
  // 削除に失敗した持ち物は、行を元の位置に戻して、その行の下に理由を出す
  deleteErrors: ReadonlyMap<number, string>;
};

type Watcher = {
  onChanges: (changes: UnsavedChanges) => void;
  onEdited: (item: PackingListItem) => void;
  onFailed: (failure: unknown) => void;
};

type Entry = UnsavedEdit & { seq: number };

type ListState = {
  edits: Map<number, Entry>;
  deleteErrors: Map<number, string>;
  changes: UnsavedChanges;
  watchers: Set<Watcher>;
};

// D-150：保存中に画面を離れて戻っても（まとめ表示との行き来も）書いた名前・メモを出し続け、失敗した編集と
// 削除の理由も消さないよう、画面の部品ではなくここに持つ。アプリを開いている間のメモリだけで、ブラウザには保存しない
// （ログイン・ログアウトの後はページを読み込み直すので残らない、lib/reloadTo）。追加（D-149）の unsavedItems と同じ形
const lists = new Map<number, ListState>();
const NO_CHANGES: UnsavedChanges = {
  edits: new Map(),
  deleteErrors: new Map(),
};
let lastSeq = 0;

function stateOf(listId: number): ListState {
  let state = lists.get(listId);
  if (!state) {
    state = {
      edits: new Map(),
      deleteErrors: new Map(),
      changes: NO_CHANGES,
      watchers: new Set(),
    };
    lists.set(listId, state);
  }
  return state;
}

// 変えた後の内容を、新しい入れ物にして開いている画面へ渡す（同じ入れ物のままだと描き直されない）
function publish(listId: number): void {
  const state = stateOf(listId);
  state.changes = {
    edits: new Map(state.edits),
    deleteErrors: new Map(state.deleteErrors),
  };
  for (const watcher of state.watchers) watcher.onChanges(state.changes);
}

/** 行に出す名前・メモ。まだ保存できていない編集があれば、書いた内容（前後の空白などは保存と同じに整える） */
export function withUnsavedEdit(
  item: PackingListItem,
  edit: UnsavedEdit | undefined,
): PackingListItem {
  if (!edit) return item;
  return {
    ...item,
    ...(edit.body.name !== undefined && {
      name: trimLikeLaravel(edit.body.name),
    }),
    ...(edit.body.memo !== undefined && {
      memo: normalizeMemo(edit.body.memo),
    }),
  };
}

// API-11。保存できたら、開いている画面へ保存できた持ち物を渡してから編集を消す。どちらも画面の状態の更新なので
// 同じ描き直しにまとまり、名前が一瞬元に戻って見えない。画面を開いていなければ渡さない（次に開いたときの読み直しで出る）
async function send(listId: number, itemId: number, seq: number) {
  const entry = stateOf(listId).edits.get(itemId);
  // 送る前に、もう一度編集した（新しい方を送る）・取り消した・持ち物を削除した
  if (!entry || entry.seq !== seq) return;
  try {
    const item = await clientApi<PackingListItem>(`/items/${itemId}`, {
      method: "PATCH",
      // 前後空白の削除・空欄→null・改行のそろえはLaravelに任せる（V-08・V-33・C-01・D-92）
      body: entry.body,
    });
    const state = stateOf(listId);
    for (const watcher of state.watchers) watcher.onEdited(item);
    // 送っている間にもう一度編集していたら、その保存が終わるまで書いた内容を出し続ける
    if (state.edits.get(itemId)?.seq === seq) {
      state.edits.delete(itemId);
      publish(listId);
    }
  } catch (failure) {
    const state = stateOf(listId);
    // 送っている間にもう一度編集した・取り消した・持ち物を削除した（削除の後に届いた404など）ときは、新しい操作に任せる
    if (state.edits.get(itemId)?.seq !== seq) return;
    if (isNotFound(failure)) {
      // ほかのメンバーが消した・リストがなくなった。画面は読み直す（ListDetail）
      state.edits.delete(itemId);
    } else {
      // D-150（利用者が案から選んだ）：失敗した編集は消さずに書いた内容のまま残し、理由を添えて
      // 「もう一度保存」「取り消す」を選んでもらう（入力を残す、C-04）。保存できたか分からないこともあるので、自動では送り直さない
      state.edits.set(itemId, { ...entry, error: itemErrorMessage(failure) });
    }
    publish(listId);
    for (const watcher of state.watchers) watcher.onFailed(failure);
  }
}

/**
 * 確定した名前・メモを、保存を待たずに行に出し、裏で送る。保存中・失敗した編集の続きなら、
 * 前に変えた項目も一緒に送る（行に出している内容をそのまま保存する）
 */
export function saveItemEdit(
  listId: number,
  itemId: number,
  body: ItemEditBody,
): void {
  const state = stateOf(listId);
  const previous = state.edits.get(itemId);
  lastSeq += 1;
  const seq = lastSeq;
  state.edits.set(itemId, {
    body: { ...previous?.body, ...body },
    error: null,
    seq,
  });
  publish(listId);
  enqueueItemSave(listId, () => send(listId, itemId, seq));
}

/** 失敗した編集を送り直す */
export function retryItemEdit(listId: number, itemId: number): void {
  const entry = stateOf(listId).edits.get(itemId);
  if (!entry || entry.error === null) return;
  saveItemEdit(listId, itemId, entry.body);
}

/** 保存中・失敗した編集を送らずに消す（「取り消す」・持ち物を削除したとき）。行は保存されている名前・メモに戻る */
export function discardItemEdit(listId: number, itemId: number): void {
  const state = stateOf(listId);
  if (!state.edits.delete(itemId)) return;
  publish(listId);
}

/** 削除に失敗した理由を覚える。null で消す（もう一度削除・編集したとき） */
export function setDeleteError(
  listId: number,
  itemId: number,
  error: string | null,
): void {
  const state = stateOf(listId);
  if (error === null) {
    if (!state.deleteErrors.delete(itemId)) return;
  } else {
    state.deleteErrors.set(itemId, error);
  }
  publish(listId);
}

/**
 * そのリストの、まだ保存できていない編集と、削除に失敗した理由。編集を保存できたら onEdited、
 * 失敗したら onFailed を呼ぶ（画面を開いている間だけ）。保存できた持ち物を一覧に入れる更新と同じ描き直しにまとめるため、
 * 画面の状態（useState）に写す
 */
export function useUnsavedChanges(
  listId: number,
  handlers: Pick<Watcher, "onEdited" | "onFailed">,
): UnsavedChanges {
  // 描くときは覚える場所を作らない（サーバーで描くときにも通るため）
  const [changes, setChanges] = useState(
    () => lists.get(listId)?.changes ?? NO_CHANGES,
  );
  const onEdited = useEffectEvent(handlers.onEdited);
  const onFailed = useEffectEvent(handlers.onFailed);

  useEffect(() => {
    const state = stateOf(listId);
    const watcher: Watcher = {
      onChanges: setChanges,
      onEdited: (item) => onEdited(item),
      onFailed: (failure) => onFailed(failure),
    };
    state.watchers.add(watcher);
    // 描いてから見始めるまでの間に変わっていたら、今の内容に合わせる
    watcher.onChanges(state.changes);
    return () => {
      state.watchers.delete(watcher);
    };
  }, [listId]);

  return changes;
}
