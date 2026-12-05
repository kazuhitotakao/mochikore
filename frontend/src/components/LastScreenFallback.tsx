"use client";

import { useEffect } from "react";
import {
  forgetLastScreen,
  isRestoredScreen,
  restoredScreen,
} from "@/lib/lastScreenMemory";
import { START_PATH } from "@/lib/lastScreen";

/**
 * D-182：開き直して戻した画面が「ページが見つかりません」（リストが削除された・共同編集から外されたなど）だったときは、
 * 覚えた画面を忘れて、ふつうの開き先（自分のリスト一覧 SC-05、D-147）へ移る。画面には何も出さない。
 */
export function LastScreenFallback() {
  useEffect(() => {
    const screen = restoredScreen();
    if (!screen || !isRestoredScreen(screen)) return;
    forgetLastScreen();
    window.location.replace(START_PATH);
  }, []);

  return null;
}
