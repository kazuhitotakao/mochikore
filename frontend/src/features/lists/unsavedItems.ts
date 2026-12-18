import { useEffect, useEffectEvent, useState } from "react";
import { trimLikeLaravel } from "@/features/auth/validation";
import { clientApi } from "@/lib/api/client";
import type { PackingListItem } from "@/types/api";
import { itemErrorMessage } from "./itemErrors";

type PendingAnchor = { savedId?: number; previous: AdditionAnchor };
export type AdditionAnchor = number | PendingAnchor;
export type InlineAddition = { groupId: number; after: AdditionAnchor };

// まだ保存していない行や失敗した行も、確定済みの直前の行を起点にする。
// 後から失敗した行を再試行すれば、保存できた次の行よりも前に戻せる。
export function savedAnchorId(anchor: AdditionAnchor): number {
  while (typeof anchor !== "number") {
    if (anchor.savedId !== undefined) return anchor.savedId;
    anchor = anchor.previous;
  }
  return anchor;
}

/** D-149：追加欄で確定して、まだ保存できていない持ち物（保存中・失敗した） */
export type UnsavedItem = {
  // 画面の中だけの印。保存できるまで持ち物の ID はない
  key: string;
  // 入力したままの名前とメモ（送るときも、もう一度追加するときもこのまま送る）
  name: string;
  memo: string;
  insertion?: { groupId: number; anchor: PendingAnchor };
  // 失敗したときの理由。null なら保存中
  error: string | null;
};

type Watcher = {
  onRows: (rows: UnsavedItem[]) => void;
  onSaved: (item: PackingListItem, afterId?: number) => void;
  onFailed: (failure: unknown) => void;
};

type ListState = {
  rows: UnsavedItem[];
  // 保存は確定した順に1つずつ送る（API-10 は全体の末尾に足すので、画面と同じ順に並べるため）
  queue: Promise<void>;
  watchers: Set<Watcher>;
};

// D-149：リストごとの、まだ保存できていない持ち物。保存中に画面を離れて戻っても（まとめ表示との行き来も）行を出し続け、
// 失敗した行も消さないよう、画面の部品ではなくここに持つ。アプリを開いている間のメモリだけで、ブラウザには保存しない。
// ログイン・ログアウトの後はページを読み込み直すので残らない（lib/reloadTo）
const lists = new Map<number, ListState>();
const NO_ROWS: UnsavedItem[] = [];
let lastKey = 0;

export function waitForItemAdds(listId: number): Promise<void> {
  return lists.get(listId)?.queue ?? Promise.resolve();
}

function stateOf(listId: number): ListState {
  let state = lists.get(listId);
  if (!state) {
    state = { rows: NO_ROWS, queue: Promise.resolve(), watchers: new Set() };
    lists.set(listId, state);
  }
  return state;
}

function updateRows(
  listId: number,
  update: (rows: UnsavedItem[]) => UnsavedItem[],
): void {
  const state = stateOf(listId);
  state.rows = update(state.rows);
  for (const watcher of state.watchers) watcher.onRows(state.rows);
}

function enqueue(listId: number, row: UnsavedItem): void {
  const state = stateOf(listId);
  // 送るものはそれぞれ失敗を自分で扱うので、前の保存が失敗しても次は送る
  state.queue = state.queue.then(() => send(listId, row));
}

// API-10。保存できたら、開いている画面へ保存できた持ち物を渡してから行を消す。どちらも画面の状態の更新なので
// 同じ描き直しにまとまり、同じ位置・大きさの行が入れ替わって見える（UnsavedItemRow）。画面を開いていなければ渡さない
// （次に開いたときの読み込み・読み直しで出る）
async function send(listId: number, row: UnsavedItem): Promise<void> {
  try {
    const insertion = row.insertion;
    const afterId = insertion && savedAnchorId(insertion.anchor.previous);
    const item = await clientApi<PackingListItem>(`/lists/${listId}/items`, {
      method: "POST",
      // 前後空白の削除・空欄→null・改行のそろえはLaravelに任せる（V-08・V-33・C-01・D-92）。
      // メモを書いていなければ送らない（API-10 は省略でメモなし）
      body: {
        name: row.name,
        ...(trimLikeLaravel(row.memo) !== "" && { memo: row.memo }),
        ...(insertion && {
          insert_after: { group_id: insertion.groupId, item_id: afterId },
        }),
      },
    });
    if (insertion) insertion.anchor.savedId = item.id;
    for (const watcher of stateOf(listId).watchers)
      watcher.onSaved(item, afterId);
    updateRows(listId, (rows) => rows.filter((other) => other.key !== row.key));
  } catch (failure) {
    // D-149（利用者が案から選んだ）：失敗した行は消さずに残し、理由を添えて「もう一度追加」「取り消す」を選んでもらう
    // （入力を残す、C-05）。通信の失敗では保存できたか分からないこともあるので、自動では送り直さない（C-04）
    const error = itemErrorMessage(failure);
    updateRows(listId, (rows) =>
      rows.map((other) =>
        other.key === row.key ? { ...other, error } : other,
      ),
    );
    for (const watcher of stateOf(listId).watchers) watcher.onFailed(failure);
  }
}

/** 確定した持ち物を、保存を待たずに行として出し、裏で送る */
export function addUnsavedItem(
  listId: number,
  name: string,
  memo: string,
  placement?: InlineAddition,
): AdditionAnchor | undefined {
  lastKey += 1;
  const row: UnsavedItem = {
    key: `unsaved-${lastKey}`,
    name,
    memo,
    ...(placement && {
      insertion: {
        groupId: placement.groupId,
        anchor: { previous: placement.after },
      },
    }),
    error: null,
  };
  updateRows(listId, (rows) => [...rows, row]);
  enqueue(listId, row);
  return row.insertion?.anchor;
}

/**
 * 失敗した行を送り直す。送る順に合わせて、まだ保存していない行の最後へ移す
 * （保存できると全体の末尾に入るので、ほかの保存中の行より上に残すと、保存できたときに順番が入れ替わって見える）
 */
export function retryUnsavedItem(listId: number, key: string): void {
  const row = stateOf(listId).rows.find((other) => other.key === key);
  if (!row || row.error === null) return;
  const retried = { ...row, error: null };
  updateRows(listId, (rows) => [
    ...rows.filter((other) => other.key !== key),
    retried,
  ]);
  enqueue(listId, retried);
}

/** 失敗した行を取り消す（送らずに消す） */
export function discardUnsavedItem(listId: number, key: string): void {
  updateRows(listId, (rows) => rows.filter((other) => other.key !== key));
}

/**
 * そのリストの、まだ保存できていない持ち物。保存できたら onSaved、失敗したら onFailed を呼ぶ（画面を開いている間だけ）。
 * 行は画面の状態（useState）に写す。保存できた持ち物を一覧に足す更新と同じ描き直しにまとめるため
 */
export function useUnsavedItems(
  listId: number,
  handlers: Pick<Watcher, "onSaved" | "onFailed">,
): UnsavedItem[] {
  // 描くときは覚える場所を作らない（サーバーで描くときにも通るため）
  const [rows, setRows] = useState(() => lists.get(listId)?.rows ?? NO_ROWS);
  const onSaved = useEffectEvent(handlers.onSaved);
  const onFailed = useEffectEvent(handlers.onFailed);

  useEffect(() => {
    const state = stateOf(listId);
    const watcher: Watcher = {
      onRows: setRows,
      onSaved: (item, afterId) => onSaved(item, afterId),
      onFailed: (failure) => onFailed(failure),
    };
    state.watchers.add(watcher);
    // 描いてから見始めるまでの間に変わっていたら、今の行に合わせる
    watcher.onRows(state.rows);
    return () => {
      state.watchers.delete(watcher);
    };
  }, [listId]);

  return rows;
}
