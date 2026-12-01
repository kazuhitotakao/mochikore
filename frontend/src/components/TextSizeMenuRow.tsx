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

const LABELS: Record<TextSize, string> = {
  small: "小",
  medium: "中",
  large: "大",
};
// 選ぶ前に違いが分かるよう、選択肢の文字を大きさの順に1段ずつ変えて見せる。
// メニューの中なので、実際の大きさ（16・18・20px）より少し小さくする（利用者の指示：大きすぎる→もう少しだけ大きく）
const SAMPLE_TEXT: Record<TextSize, string> = {
  small: "text-[15px]",
  medium: "text-[17px]",
  large: "text-[19px]",
};

/**
 * D-157（利用者の指示）：「…」のメニューの中で、文字の大きさ（小・中・大、D-135・D-153）を選ぶ行。
 * リストの内容（SC-07）の「…」は target="list"、まとめ表示（SC-20）の「…」は target="combined"。
 * 押した瞬間に変わり、メニューは開いたままにする（変わった様子をその場で見られるように）。
 * 大きさはこの端末のブラウザに覚え、この端末の全部のリスト（まとめ表示は全部のまとめ表示）に効く。通信しない。
 * 印の付け替えは TextSizeSync が覚えた値を見て行うので、ここでは値を書くだけにする。
 */
export function TextSizeMenuRow({ target }: { target: TextSizeTarget }) {
  const titleId = useId();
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
    <li className="flex min-h-11 items-center justify-between gap-3 px-4 py-1">
      <span id={titleId}>文字の大きさ</span>
      <div
        role="radiogroup"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        // 見た目は高さ36pxの丸い枠に収め、押せる範囲（44px四方）は枠の上下へはみ出させる（利用者の指示：大きすぎる→もう少しだけ大きく）
        className="flex h-9 shrink-0 items-center rounded-full border border-line bg-sunken px-0.5"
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
              // 押せる範囲は高さ44px・幅44px。選んでいる印（深い緑の丸）は内側の32pxにだけ描く
              className="group flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
            >
              <span
                className={`flex h-8 min-w-10 items-center justify-center rounded-full px-2 transition-colors ${SAMPLE_TEXT[option]} ${checked ? "bg-brand font-bold text-background" : "text-muted group-pressed:bg-sand group-pressed:duration-0 group-hover:text-brand"}`}
              >
                {LABELS[option]}
              </span>
            </button>
          );
        })}
      </div>
    </li>
  );
}
