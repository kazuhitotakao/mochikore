import {
  useCallback,
  useEffect,
  useEffectEvent,
  useSyncExternalStore,
} from "react";
import {
  subscribeUnsentChecks,
  unsentCheckCount,
  watchUnsentResults,
  type UnsentResultWatcher,
} from "./unsentChecks";

/**
 * D-302：そのリストの、まだ送っていないチェックの数（画面下に出す）。後から送れたら onSent、
 * 通信のほかの理由で保存できなかったら onRefused を呼ぶ（画面を開いている間だけ。開いていない間に断られた分は、開いたときに呼ぶ）
 */
export function useUnsentChecks(
  listId: number,
  handlers: UnsentResultWatcher,
): number {
  const subscribe = useCallback(
    (onChange: () => void) => subscribeUnsentChecks(listId, onChange),
    [listId],
  );
  // サーバーで描くときと、読み込んだ直後は 0（メモリだけに持つので、読み込み直すと残っていない）
  const count = useSyncExternalStore(
    subscribe,
    () => unsentCheckCount(listId),
    () => 0,
  );
  const onSent = useEffectEvent(handlers.onSent);
  const onRefused = useEffectEvent(handlers.onRefused);

  useEffect(
    () =>
      watchUnsentResults(listId, {
        onSent: (check, saved) => onSent(check, saved),
        onRefused: (check, failure) => onRefused(check, failure),
      }),
    [listId],
  );

  return count;
}
