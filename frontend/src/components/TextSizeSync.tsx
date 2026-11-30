"use client";

import { useLayoutEffect } from "react";
import { readStored, subscribeStored } from "@/lib/deviceMemory";
import {
  LEGACY_COMPACT_KEY,
  LEGACY_TEXT_SIZE_KEY,
  TEXT_SIZE_ATTRIBUTES,
  TEXT_SIZE_KEYS,
  textSizeFrom,
  type TextSizeTarget,
} from "@/lib/textSize";

const TARGETS: readonly TextSizeTarget[] = ["list", "combined"];

/**
 * D-135・D-153：文字の大きさの印（<html> の data-text-size・data-combined-text-size）を、覚えた値に合わせ続ける。
 * 画面には何も出さない。開いたときの印は layout.tsx の <head> の文が付ける。ここでは、アカウント設定（SC-12）や
 * 別のタブで選び直したときに付け替える。開発中は React が確認のために部品を作り直し、<html> の印を戻すので、
 * 描く前に付け直す役目もある。
 */
export function TextSizeSync() {
  useLayoutEffect(() => {
    const apply = () => {
      for (const target of TARGETS) {
        document.documentElement.setAttribute(
          TEXT_SIZE_ATTRIBUTES[target],
          textSizeFrom(
            target,
            readStored(TEXT_SIZE_KEYS[target]),
            readStored(LEGACY_TEXT_SIZE_KEY),
            readStored(LEGACY_COMPACT_KEY),
          ),
        );
      }
    };
    apply();
    return subscribeStored(apply);
  }, []);

  return null;
}
