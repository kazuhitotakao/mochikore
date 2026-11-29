import { useEffect, useState } from "react";

// D-148：開いている間に一度画面に出した、サーバーで描いた画面の印（renderId）。
// Next.js が手元に残した画面を使い回したとき（同じ印の画面がもう一度出たとき）を見分けるため。メモリだけに持つ
const shown = new Set<string>();

/**
 * D-148：この画面が、手元に残した画面を使い回して出したものか（一度開いた画面へもう一度移った・戻る・進む）。
 * サーバーから届いたばかりの画面では false。出した時点で決め、読み直して新しい印が届いたら false になる。
 * renderId はページ（Server Component）が描くたびに作る印（crypto.randomUUID）。
 */
export function useReusedRender(renderId: string): boolean {
  const [reusedId] = useState(() => (shown.has(renderId) ? renderId : null));
  useEffect(() => {
    shown.add(renderId);
  }, [renderId]);
  return reusedId === renderId;
}
