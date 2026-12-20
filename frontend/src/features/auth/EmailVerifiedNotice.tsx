"use client";

import { useEffect, useState } from "react";
import { dropSearchParam } from "@/lib/dropSearchParam";

// 出した描画の印（renderId）。メモリだけに持つ
const shownRenders = new Set<string>();

/**
 * D-121：招待リンクから会員登録した人が、メール認証を済ませて招待の画面（SC-19）へ進んできたときの通知。
 * D-256：見出しの下に出したまま残すが、再読み込みでは出し直さないよう、URL の印（`?verified=1`）は外す。
 * 手元に残した画面（D-148）を使い回したときは印があったときのまま描き直されるので、同じ描画では1回だけ出す
 */
export function EmailVerifiedNotice({ renderId }: { renderId: string }) {
  const [shown] = useState(() => !shownRenders.has(renderId));

  useEffect(() => {
    shownRenders.add(renderId);
    dropSearchParam("verified");
  }, [renderId]);

  if (!shown) return null;
  return <p role="status">メール認証が完了しました。</p>;
}
