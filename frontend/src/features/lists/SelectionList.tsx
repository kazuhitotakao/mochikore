"use client";

import type { PackingListGroup, PackingListItem } from "@/types/api";
import { listSections } from "./ungroupedPlacement";

type Props = {
  // 画面に出しているグループ（全部チェック済みで隠しているグループは、選ぶ表示にも出さない、D-101）
  groups: PackingListGroup[];
  // 画面に出している持ち物（チェック済みを隠しているときは含まない、D-95）。未分類の置き場所は groups にそろえて渡す（D-295）
  visibleItems: PackingListItem[];
  selectedItemIds: ReadonlySet<number>;
  selectedGroupIds: ReadonlySet<number>;
  disabled: boolean;
  onToggleItem: (itemId: number) => void;
  onToggleGroup: (groupId: number) => void;
};

/**
 * SC-07-18・D-100「選んで削除」の選ぶ表示。持ち物の行とグループの見出しを押して選ぶ。
 * グループを選ぶと、中の持ち物（隠れたチェック済みも含む）もまとめて選ばれる。
 * この間は、ドラッグ・チェック・名前の編集・行の「…」は使えない。
 */
export function SelectionList({
  groups,
  visibleItems,
  selectedItemIds,
  selectedGroupIds,
  disabled,
  onToggleItem,
  onToggleGroup,
}: Props) {
  function renderRows(rows: PackingListItem[], indented: boolean) {
    return (
      <ul className={`flex flex-col ${indented ? "pl-7" : ""}`}>
        {rows.map((item) => {
          // グループごと選んでいる持ち物は、1件ずつは外せない
          const byGroup =
            item.group_id !== null && selectedGroupIds.has(item.group_id);
          const selected = byGroup || selectedItemIds.has(item.id);
          return (
            <li key={item.id} className="border-b border-line-soft">
              <button
                type="button"
                aria-pressed={selected}
                disabled={disabled || byGroup}
                onClick={() => onToggleItem(item.id)}
                // D-135・D-291：文字の大きさに合わせ、選ぶ前の行（ItemRow）と同じ高さ・文字にする
                className="flex min-h-12 w-full items-center gap-2 py-0.5 text-left disabled:cursor-default xsmall:min-h-10 large:min-h-14 xlarge:min-h-16"
              >
                <SelectMark selected={selected} />
                <span className="min-w-0 flex-1 wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl">
                  {item.name}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  if (groups.length === 0) return renderRows(visibleItems, false);

  return (
    <div className="flex flex-col gap-4">
      {listSections(groups, visibleItems).map(({ key, group, items: rows }) => {
        // グループに入っていない持ち物は、見出しを置かず1件ずつ選ぶ（画面と同じ場所に出す、D-295）
        if (!group) {
          return (
            <section
              key={key}
              aria-label="グループに入っていない項目"
              className="flex flex-col gap-1"
            >
              {renderRows(rows, false)}
            </section>
          );
        }
        const selected = selectedGroupIds.has(group.id);
        return (
          <section
            key={key}
            aria-label={group.name}
            className="flex flex-col gap-1"
          >
            <h2 className="-mx-2 rounded-lg bg-brand-soft font-bold wrap-break-word">
              <button
                type="button"
                aria-pressed={selected}
                aria-label={`${group.name}（グループごと選ぶ）`}
                disabled={disabled}
                onClick={() => onToggleGroup(group.id)}
                className="flex min-h-11 w-full items-center gap-2 px-2 text-left large:min-h-13 xlarge:min-h-15"
              >
                <SelectMark selected={selected} />
                <span className="min-w-0 flex-1 xsmall:text-sm large:text-lg xlarge:text-xl">
                  {group.name}
                  <span className="text-sm font-normal whitespace-nowrap text-muted">
                    （{rows.length}件）
                  </span>
                </span>
              </button>
            </h2>
            {renderRows(rows, true)}
          </section>
        );
      })}
    </div>
  );
}

// 完了チェック（四角）と見分けられるよう、丸い印にする。選ぶと塗りつぶして ✓ を出す（色だけで示さない）。
// SC-09 で選んだ持ち物（D-112）にも同じ印を使う。partial は、グループの中の一部だけを選んでいるときの「−」（SC-22-7）
export function SelectMark({
  selected,
  partial = false,
}: {
  selected: boolean;
  partial?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-xs ${
        selected || partial
          ? "border-brand bg-brand text-white"
          : "border-line-strong"
      }`}
    >
      {selected ? "✓" : partial ? "−" : ""}
    </span>
  );
}
