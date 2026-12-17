"use client";

import { useId, useSyncExternalStore } from "react";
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

const LABELS: Record<TextSize, string> = {
  xsmall: "小",
  compact: "やや小",
  small: "標準",
  medium: "やや大",
  large: "大",
};

/**
 * D-157：「…」のメニューに置く5段階のスライダー。
 * リストの内容（SC-07）の「…」は target="list"、まとめ表示（SC-20）の「…」は target="combined"。
 * 押した瞬間に変わり、メニューは開いたままにする（変わった様子をその場で見られるように）。
 * 大きさはこの端末のブラウザに覚え、この端末の全部のリスト（まとめ表示は全部のまとめ表示）に効く。通信しない。
 * 印の付け替えは TextSizeSync が覚えた値を見て行うので、ここでは値を書くだけにする。
 */
export function TextSizeMenuRow({ target }: { target: TextSizeTarget }) {
  const sliderId = useId();
  const readSize = (): TextSize =>
    textSizeFrom(
      target,
      readStored(TEXT_SIZE_KEYS[target]),
      readStored(LEGACY_TEXT_SIZE_KEY),
    );
  // サーバーでは初期値を使い、選択の印はブラウザが覚えた値に合わせる。
  const size = useSyncExternalStore(
    subscribeStored,
    readSize,
    (): TextSize => DEFAULT_TEXT_SIZE,
  );

  function choose(next: TextSize) {
    writeStored(TEXT_SIZE_KEYS[target], next);
    // 前の値（D-126・D-135）は、リストの内容の大きさを選び直したら使わないので消す
    if (target === "list") {
      for (const key of [LEGACY_TEXT_SIZE_KEY, LEGACY_COMPACT_KEY]) {
        if (readStored(key) !== null) writeStored(key, null);
      }
    }
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={sliderId} className="text-sm font-medium">
          文字の大きさ
        </label>
        <span
          aria-hidden="true"
          className="text-xs font-medium text-brand-deep"
        >
          {LABELS[size]}
        </span>
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-line bg-sunken/60 px-3 text-sm text-muted">
        <span aria-hidden="true">小</span>
        <div className="relative flex min-w-0">
          <input
            id={sliderId}
            type="range"
            min={0}
            max={TEXT_SIZES.length - 1}
            step={1}
            value={TEXT_SIZES.indexOf(size)}
            aria-valuetext={LABELS[size]}
            onChange={(event) => {
              const next = TEXT_SIZES[event.currentTarget.valueAsNumber];
              if (next) choose(next);
            }}
            className="min-h-11 w-full min-w-0 rounded-lg accent-brand focus-visible:outline-2 focus-visible:outline-brand"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-2 bottom-1.5 flex justify-between"
          >
            {TEXT_SIZES.map((option) => (
              <span
                key={option}
                className={`h-1 w-px rounded-full ${option === size ? "bg-brand" : "bg-line-strong"}`}
              />
            ))}
          </div>
        </div>
        <span aria-hidden="true">大</span>
      </div>
    </li>
  );
}
