"use client";

import { useLayoutEffect } from "react";
import { readStored, subscribeStored } from "@/lib/deviceMemory";
import {
  LEGACY_COMPACT_KEY,
  TEXT_SIZE_ATTRIBUTE,
  TEXT_SIZE_KEY,
  textSizeFrom,
} from "@/lib/textSize";

/**
 * D-135：文字の大きさの印（<html> の data-text-size）を、覚えた値に合わせ続ける。画面には何も出さない。
 * 開いたときの印は layout.tsx の <head> の文が付ける。ここでは、アカウント設定（SC-12）や別のタブで選び直したときに
 * 付け替える。開発中は React が確認のために部品を作り直し、<html> の印を消すので、描く前に付け直す役目もある。
 */
export function TextSizeSync() {
  useLayoutEffect(() => {
    const apply = () => {
      const size = textSizeFrom(
        readStored(TEXT_SIZE_KEY),
        readStored(LEGACY_COMPACT_KEY),
      );
      if (size === "medium") {
        document.documentElement.removeAttribute(TEXT_SIZE_ATTRIBUTE);
      } else {
        document.documentElement.setAttribute(TEXT_SIZE_ATTRIBUTE, size);
      }
    };
    apply();
    return subscribeStored(apply);
  }, []);

  return null;
}
