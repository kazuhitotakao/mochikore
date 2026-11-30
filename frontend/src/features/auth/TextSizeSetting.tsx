"use client";

import { useId, useRef, useSyncExternalStore, type KeyboardEvent } from "react";
import { readStored, subscribeStored, writeStored } from "@/lib/deviceMemory";
import {
  DEFAULT_TEXT_SIZE,
  LEGACY_COMPACT_KEY,
  LEGACY_TEXT_SIZE_KEY,
  TEXT_SIZE_KEYS,
  TEXT_SIZES,
  textSizeFrom,
  type TextSize,
  type TextSizeTarget,
} from "@/lib/textSize";
import { SettingRow } from "./SettingRow";

const LABELS: Record<TextSize, string> = {
  small: "小",
  medium: "中",
  large: "大",
};
// 選ぶ前に違いが分かるよう、選択肢の文字をその大きさで見せる
const SAMPLE_TEXT: Record<TextSize, string> = {
  small: "text-base",
  medium: "text-lg",
  large: "text-xl",
};
// D-153（利用者の指示）：リストの内容とまとめ表示は別に選ぶ
const TEXTS: Record<TextSizeTarget, { title: string; description: string }> = {
  list: {
    title: "文字の大きさ",
    description:
      "リストの内容の、持ち物の行の文字の大きさです。小にすると一度に多く見えます。",
  },
  combined: {
    title: "まとめ表示の文字の大きさ",
    description: "まとめ表示の、持ち物の行の文字の大きさです。",
  },
};

/**
 * SC-12-11・D-135・D-153：文字の大きさ（小・中・大）を選ぶ。リストの内容（SC-07）とまとめ表示（SC-20）の
 * 持ち物の行と見出しの文字・行の高さが変わる（target ごとに別の値）。この端末のブラウザに覚えるだけで、通信しない。
 * 印の付け替えは TextSizeSync が覚えた値を見て行うので、ここでは値を書くだけにする。
 */
export function TextSizeSetting({ target }: { target: TextSizeTarget }) {
  const titleId = useId();
  const descriptionId = useId();
  const options = useRef<Partial<Record<TextSize, HTMLButtonElement | null>>>(
    {},
  );
  const readSize = (): TextSize =>
    textSizeFrom(
      target,
      readStored(TEXT_SIZE_KEYS[target]),
      readStored(LEGACY_TEXT_SIZE_KEY),
      readStored(LEGACY_COMPACT_KEY),
    );
  // サーバーでの表示は中（初めの値）にし、覚えた値は表示の後に反映する
  const size = useSyncExternalStore(
    subscribeStored,
    readSize,
    (): TextSize => DEFAULT_TEXT_SIZE,
  );

  function choose(next: TextSize) {
    // 前の値（D-126・D-135）は、リストの内容の大きさを選び直したら使わないので消す
    if (target === "list") {
      writeStored(LEGACY_TEXT_SIZE_KEY, null);
      writeStored(LEGACY_COMPACT_KEY, null);
    }
    writeStored(TEXT_SIZE_KEYS[target], next);
  }

  // 選択肢のまとまり（radiogroup）の決まりどおり、矢印キーで選び直し、カーソルも一緒に移す
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = TEXT_SIZES.indexOf(size);
    const next =
      TEXT_SIZES[(index + step + TEXT_SIZES.length) % TEXT_SIZES.length];
    choose(next);
    options.current[next]?.focus();
  }

  return (
    <SettingRow
      title={TEXTS[target].title}
      titleId={titleId}
      action={
        <div
          role="radiogroup"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onKeyDown={handleKeyDown}
          className="flex shrink-0 rounded-full border border-line bg-sunken p-0.5"
        >
          {TEXT_SIZES.map((option) => {
            const checked = option === size;
            return (
              <button
                key={option}
                ref={(element) => {
                  options.current[option] = element;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                onClick={() => choose(option)}
                // 押せる範囲は、外枠の余白と合わせて高さ44px・幅44px
                className={`flex min-h-10 min-w-11 items-center justify-center rounded-full px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${SAMPLE_TEXT[option]} ${checked ? "bg-brand font-bold text-background" : "text-muted press hover:text-brand"}`}
              >
                {LABELS[option]}
              </button>
            );
          })}
        </div>
      }
    >
      <p id={descriptionId} className="text-sm text-muted">
        {TEXTS[target].description}
      </p>
    </SettingRow>
  );
}
