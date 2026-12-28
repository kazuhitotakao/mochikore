"use client";

import { useSyncExternalStore } from "react";
import { readStored, subscribeStored, writeStored } from "@/lib/deviceMemory";
import type { PackingListItem } from "@/types/api";
import {
  NO_RESTOCK_BAR_MEMORY,
  parseRestockBar,
  restockBarKey,
  setRestockBarShown,
  skipRestockBar,
  type RestockBarMemory,
  type RestockBarStore,
} from "./restockBar";

// useSyncExternalStore は同じ値なら同じ入れ物を求めるので、読んだ文字列ごとに控える（useCollapsedGroups と同じ）
const parsed = new Map<
  string,
  { raw: string | null; lists: RestockBarStore }
>();

function readMemory(userId: number, listId: number): RestockBarMemory {
  const key = restockBarKey(userId);
  const raw = readStored(key);
  let cached = parsed.get(key);
  if (!cached || cached.raw !== raw) {
    cached = { raw, lists: parseRestockBar(raw) };
    parsed.set(key, cached);
  }
  return cached.lists.get(listId) ?? NO_RESTOCK_BAR_MEMORY;
}

/**
 * D-279：リストの上の買い足し候補の行（SC-07-30）の、この端末に覚えた設定と見送り。
 * 利用者・リストごとに分けて覚える（同じ端末の別のアカウント・ほかのリストと混ぜない）。通信しないので、
 * 見送っても設定を変えても、リスト・項目・チェックの履歴・ほかのメンバーの画面は変わらない。
 * memory が null なのは、利用者のIDが分からないとき（API がまだ返していない）と、
 * サーバーでの表示・ページを読み込んだ直後（覚えた値を読む前）。
 * 別のタブで変えたときも合わせる（lib/deviceMemory.ts）。保存できない端末では、開いている間だけ覚える
 */
export function useRestockBar(userId: number | undefined, listId: number) {
  const memory = useSyncExternalStore(
    subscribeStored,
    () => (userId === undefined ? null : readMemory(userId, listId)),
    () => null,
  );

  // 描いたときの値ではなく、今覚えている値から作る（別のタブ・ほかのリストで書いた分を消さない）
  function write(
    change: (raw: string | null, now: number) => string | null,
  ): void {
    if (userId === undefined) return;
    const key = restockBarKey(userId);
    writeStored(key, change(readStored(key), Date.now()));
  }

  return {
    memory,
    /** 「…」の「買い足し候補を上に表示」 */
    setShown(shown: boolean): void {
      write((raw, now) => setRestockBarShown(raw, listId, shown, now));
    },
    /** 「×」：今出している候補を見送る。itemIds はこのリストの全部の項目のID */
    skip(candidates: readonly PackingListItem[], itemIds: number[]): void {
      write((raw, now) =>
        skipRestockBar(raw, listId, candidates, itemIds, now),
      );
    },
  };
}
