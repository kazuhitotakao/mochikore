"use client";

import { useLayoutEffect } from "react";
import { readStored, subscribeStored } from "@/lib/deviceMemory";
import { PUBLIC_BAR_ATTRIBUTE, PUBLIC_BAR_KEY } from "@/lib/publicBar";

/**
 * D-209：公開リストの帯の印（<html> の data-public-bar）を、覚えた値に合わせ続ける。画面には何も出さない。
 * 開いたときの印は layout.tsx の <head> の文が付ける。ここでは、一覧（SC-05）が帯を出した・やめたときに付け替え、
 * 開発中に React が <html> の印を戻したときも描く前に付け直す（TextSizeSync と同じ）。
 */
export function PublicBarSync() {
  useLayoutEffect(() => {
    const apply = () =>
      document.documentElement.toggleAttribute(
        PUBLIC_BAR_ATTRIBUTE,
        readStored(PUBLIC_BAR_KEY) === "1",
      );
    apply();
    return subscribeStored(apply);
  }, []);

  return null;
}
