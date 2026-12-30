import {
  useCallback,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { useHydrating } from "@/lib/useHydrating";
import {
  hasUnsentChecks,
  restoreUnsentChecks,
  subscribeUnsentChecks,
  unsentCheckCount,
  watchUnsentResults,
  type UnsentResultWatcher,
} from "./unsentChecks";

/**
 * D-302：そのリストの、まだ送っていないチェックの数（画面下に出す）。後から送れたら onSent、
 * 通信のほかの理由で保存できなかったら onRefused を呼ぶ（画面を開いている間だけ。開いていない間に断られた分は、開いたときに呼ぶ）。
 * D-303：ページを読み込んだ直後は、サーバーが描いた内容を引き継いだ後に端末から戻し、このリストの分があれば onRestored を呼ぶ
 */
export function useUnsentChecks(
  listId: number,
  handlers: UnsentResultWatcher & { onRestored: () => void },
): number {
  const subscribe = useCallback(
    (onChange: () => void) => subscribeUnsentChecks(listId, onChange),
    [listId],
  );
  // サーバーで描くときと、それを引き継ぐ間は 0（端末から戻すのは、引き継いだ後）
  const count = useSyncExternalStore(
    subscribe,
    () => unsentCheckCount(listId),
    () => 0,
  );
  const onSent = useEffectEvent(handlers.onSent);
  const onRefused = useEffectEvent(handlers.onRefused);
  const onRestored = useEffectEvent(handlers.onRestored);
  const hydrating = useHydrating();
  const [hydrated] = useState(hydrating);

  useEffect(
    () =>
      watchUnsentResults(listId, {
        onSent: (check, saved) => onSent(check, saved),
        onRefused: (check, failure) => onRefused(check, failure),
      }),
    [listId],
  );
  useEffect(() => {
    if (!hydrated) return;
    restoreUnsentChecks();
    if (hasUnsentChecks(listId)) onRestored();
  }, [hydrated, listId]);

  return count;
}
