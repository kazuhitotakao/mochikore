import { useSyncExternalStore } from "react";

const subscribeNothing = () => () => {};

/**
 * D-303：サーバーが描いた内容をブラウザが引き継いでいる間（hydration の最初の表示）だけ true。画面を移って出したときは false。
 * 端末に覚えた値は、この間に使うとサーバーの内容と食い違うので、引き継いだ後に取り込む
 */
export function useHydrating(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  );
}
