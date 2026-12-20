"use client";

import { useCallback, useId, useRef } from "react";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import { SAVED_ITEMS_BUTTON_CLASS } from "./savedItemsButton";

// D-250：非表示にした項目・グループの1行。グループは中の項目の数、グループの中の項目はそのグループ名を添える
export type HiddenEntry =
  | { kind: "group"; id: number; name: string; itemCount: number }
  | { kind: "item"; id: number; name: string; groupName: string | null };

type Props = {
  // リストの並び（グループの順、その中は項目の順）で届く
  entries: HiddenEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestore: (entry: HiddenEntry) => void;
  // 開くボタンの id。非表示にした行にカーソルがあったときの移り先に使う
  toggleId: string;
  // 一覧の置き場所と幅。一覧はボタンの幅では狭いので、外側の基準（SC-07 は画面の下に固定した入れ物、
  // まとめ表示は各リストの下の行）に合わせて置く
  panelClassName: string;
};

/**
 * D-252（利用者が案から選んだ）：非表示にした項目・グループ（D-250）を、一覧の下ではなく、下の帯の「よく使う項目」の左の
 * 小さなボタン（目に斜線のアイコンと件数）にまとめる。一覧の中で目立たせないため。形は「よく使う項目」と同じ控えめな丸。
 * 読み上げとマウスを重ねたときの文は「非表示（n件）」（D-139 の四角と同じ考え）。
 * 押すと一覧を開き（下に入りきらなければ上に、D-125）、「戻す」で元の位置に出す。外を押す・Esc で閉じる。
 */
export function HiddenEntriesButton({
  entries,
  open,
  onOpenChange,
  onRestore,
  toggleId,
  panelClassName,
}: Props) {
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useDismiss(container, open, close);
  useMenuPlacement(open, panel, container);
  const label = `非表示（${entries.length}件）`;

  return (
    // 並べ替え（長押し）を始めない（components/dragSensors）。一覧の位置は外側の基準に合わせる（panelClassName）
    <div ref={container} data-hidden-entries="" data-no-drag>
      <button
        id={toggleId}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={panelId}
        // D-134：開いている間に一覧の下の空きを押しても、一覧を閉じるだけにする（AddItemRow）
        data-menu-trigger
        onClick={() => onOpenChange(!open)}
        className={SAVED_ITEMS_BUTTON_CLASS}
      >
        {/* 「よく使う項目」のしおりと同じく、文字の中心に合わせて0.5px下げる */}
        <Icon name="eye-off" className="size-4 translate-y-[0.5px]" />
        <span className="tabular-nums">{entries.length}</span>
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          role="region"
          aria-label={label}
          tabIndex={-1}
          className={`absolute z-30 mt-1 menu font-normal outline-none data-up:bottom-full data-up:mt-0 data-up:mb-1 ${panelClassName}`}
        >
          <p className="px-4 pt-3 pb-1 text-sm font-medium text-muted">
            {label}
          </p>
          {/* 多いときは一覧の中だけをスクロールする */}
          <ul className="flex max-h-[min(50dvh,20rem)] flex-col overflow-y-auto pb-1">
            {entries.map((entry) => (
              <li
                key={`${entry.kind}-${entry.id}`}
                className="flex items-center gap-3 border-b border-line-soft py-1 pr-2 pl-4 last:border-b-0"
              >
                <p className="flex min-w-0 flex-1 flex-col py-1.5 wrap-break-word">
                  <span className={entry.kind === "group" ? "font-bold" : ""}>
                    {entry.name}
                  </span>
                  {(entry.kind === "group" || entry.groupName !== null) && (
                    <span className="text-sm text-muted">
                      {entry.kind === "group"
                        ? `グループ・${entry.itemCount}件`
                        : entry.groupName}
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  aria-label={`${entry.name}を表示に戻す`}
                  onClick={() => onRestore(entry)}
                  className="shrink-0 btn-outline btn-sm"
                >
                  戻す
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
