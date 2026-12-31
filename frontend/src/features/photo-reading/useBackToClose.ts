import { useCallback, useEffect, useEffectEvent, useRef } from "react";

/**
 * 全画面で重ねた面を、ブラウザの戻る（端からのスワイプも）でも閉じられるようにする（SC-22-2）。
 * active になったら同じ URL の履歴を1つ足し、そこから戻ったら onBack を呼ぶ（画面は移らないので、下の画面の入力は残る）。
 * 「×」・Esc で閉じるときは、返した関数を呼んで足した履歴を取り除く（残すと、次の戻るが1回空振りする）。
 */
export function useBackToClose(
  active: boolean,
  onBack: () => void,
): () => void {
  const added = useRef(false);

  useEffect(() => {
    if (!active || added.current) return;
    added.current = true;
    // Next.js の履歴の情報は引き継がれる（SC-09 と同じ、D-113）
    window.history.pushState(null, "", window.location.href);
  }, [active]);

  const handlePopState = useEffectEvent(() => {
    if (!added.current) return;
    added.current = false;
    onBack();
  });
  useEffect(() => {
    const listener = () => handlePopState();
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  return useCallback(() => {
    if (!added.current) return;
    added.current = false;
    window.history.back();
  }, []);
}
