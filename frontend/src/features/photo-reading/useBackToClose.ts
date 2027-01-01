import { useCallback, useEffect, useEffectEvent, useRef } from "react";

/**
 * 全画面で重ねた面を、ブラウザの戻る（端からのスワイプも）でも閉じられるようにする（SC-22）。
 * active になったら同じ URL の履歴を1つ足し、そこから戻ったら onBack を呼ぶ（画面は移らないので、下の画面の入力は残る）。
 * onBack が "stay" を返したら（読み取りをやめて前の面へ戻る・破棄を確かめるなど、まだ閉じないとき）、
 * 次の戻るも受けられるよう履歴を足し直す。
 * 「×」・Esc で閉じるときは、返した関数を呼んで足した履歴を取り除く（残すと、次の戻るが1回空振りする）。
 * 取り除いてから別の画面へ移るときは、移る処理を then に渡す。
 */
export function useBackToClose(
  active: boolean,
  onBack: () => "stay" | void,
): (then?: () => void) => void {
  const added = useRef(false);
  const afterRemoved = useRef<(() => void) | null>(null);

  const addEntry = useCallback(() => {
    added.current = true;
    // Next.js の履歴の情報は引き継がれる（SC-09 と同じ、D-113）
    window.history.pushState(null, "", window.location.href);
  }, []);

  useEffect(() => {
    if (active && !added.current) addEntry();
  }, [active, addEntry]);

  const handlePopState = useEffectEvent(() => {
    const then = afterRemoved.current;
    if (then) {
      afterRemoved.current = null;
      // Next.js も同じ popstate で、戻った先（この画面）を描き直す。すぐ移ると描き直しに取り消されるので、次の順番に回す（SC-09 と同じ）
      window.setTimeout(then, 0);
      return;
    }
    if (!added.current) return;
    added.current = false;
    if (onBack() === "stay") addEntry();
  });
  useEffect(() => {
    const listener = () => handlePopState();
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  return useCallback((then?: () => void) => {
    if (!added.current) {
      then?.();
      return;
    }
    added.current = false;
    afterRemoved.current = then ?? null;
    window.history.back();
  }, []);
}
