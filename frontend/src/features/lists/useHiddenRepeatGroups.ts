"use client";

import { useCallback, useSyncExternalStore } from "react";
import { readStored, subscribeStored, writeStored } from "@/lib/deviceMemory";

// D-195（利用者が案から選んだ）：繰り返し利用のグループを隠しているかを、この端末のブラウザにリストごとに覚える
// （グループをたたむ D-110 と同じ覚え方。別の端末・共同編集のほかのメンバーとは共有しない）。
// 初めは表示なので、隠しているときだけ値を置く。リストの内容（SC-07）とまとめ表示（SC-20）で同じ値を使う
const KEY_PREFIX = "mochikore:hidden-repeat-groups:";

/**
 * D-195：繰り返し利用のグループを隠しているかと、切り替える操作。
 * サーバーでの表示は表示中にし、ブラウザで覚えた分は表示の後に反映する（D-110 と同じ）。
 */
export function useHiddenRepeatGroups(listId: number) {
  const key = `${KEY_PREFIX}${listId}`;
  const hidden = useSyncExternalStore(
    subscribeStored,
    () => readStored(key) === "1",
    () => false,
  );

  // 表示に戻す処理を effect から呼ぶので、同じリストの間は同じ関数にする
  const setHidden = useCallback(
    (value: boolean) => writeStored(key, value ? "1" : null),
    [key],
  );

  return { hidden, setHidden };
}
