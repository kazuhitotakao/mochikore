"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { saveOfflineSentCheck } from "@/features/lists/offlineLists";
import {
  startUnsentChecks,
  type SentCheck,
} from "@/features/lists/unsentChecks";

/**
 * D-303：前に開いたときに送れなかったチェックを、アプリを開いたらどの画面からでも送る。画面には何も出さない。
 * そのリストの画面が受け取れないうちに送れたら、サーバーが描いた内容（一覧の未チェックの数・リストの行）は送る前のものなので読み直す
 */
export function UnsentChecksSync() {
  const router = useRouter();
  const onSentUnseen = useEffectEvent((sent: SentCheck[]) => {
    for (const { listId, check, saved } of sent) {
      saveOfflineSentCheck(listId, check, saved);
    }
    if (sent.some(({ check }) => check.restored)) router.refresh();
  });

  useEffect(() => startUnsentChecks((sent) => onSentUnseen(sent)), []);

  return null;
}
