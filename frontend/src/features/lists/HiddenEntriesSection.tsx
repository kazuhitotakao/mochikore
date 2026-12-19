"use client";

import { useId } from "react";
import { Icon } from "@/components/Icon";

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
  // 開閉のボタンの id。非表示にした行にカーソルがあったときの移り先に使う
  toggleId: string;
  disabled?: boolean;
};

/**
 * SC-07・D-250（利用者が案から選んだ）：非表示にした項目・グループを、一覧のいちばん下にたたんで並べる。
 * 自分のリスト一覧の「非表示のリスト」（D-238）と同じ形。「戻す」で元の位置に出る。
 */
export function HiddenEntriesSection({
  entries,
  open,
  onOpenChange,
  onRestore,
  toggleId,
  disabled = false,
}: Props) {
  const contentId = useId();

  return (
    <section className="flex flex-col gap-2">
      {/* グループをたたむ矢印（D-110）と同じ向き。開いているときは下向き、たたんだときは右向き */}
      <button
        id={toggleId}
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => onOpenChange(!open)}
        className="-ml-1 flex min-h-11 items-center gap-1 self-start rounded-lg pr-2 pl-1 text-sm font-medium text-muted press-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon
          name="chevron"
          className={`size-5 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
        非表示（{entries.length}件）
      </button>
      <div id={contentId}>
        {open && (
          <ul className="flex flex-col card">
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
                  disabled={disabled}
                  onClick={() => onRestore(entry)}
                  className="shrink-0 btn-outline btn-sm"
                >
                  戻す
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
