"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import type { ListSort } from "@/types/api";
import { MenuSection } from "./ListMenu";
import { LIST_SORT_LABELS } from "./listSort";

// 利用者の指示：「更新日」「作成日」を見出しにして「新しい順」「古い順」を並べ、手動で並べ替えは見出しなしで最後に置く。
// 区切り線で3つに分ける
const SECTIONS: readonly {
  heading: string | null;
  options: readonly { value: ListSort; label: string }[];
}[] = [
  {
    heading: "更新日",
    options: [
      { value: "updated_newest", label: "新しい順" },
      { value: "updated_oldest", label: "古い順" },
    ],
  },
  {
    heading: "作成日",
    options: [
      { value: "created_newest", label: "新しい順" },
      { value: "created_oldest", label: "古い順" },
    ],
  },
  {
    heading: null,
    options: [{ value: "custom", label: LIST_SORT_LABELS.custom }],
  },
];

// 利用者の指示で、ほかのメニュー（MENU_ITEM）より詰める。指で押す端末は押せる高さ44px（D-73）を保ち、
// マウスの端末だけ行を低くする
const SORT_ITEM =
  "flex min-h-11 w-full items-center gap-2 px-3 text-left press hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-fine:min-h-9";

type Props = {
  sort: ListSort;
  onChange: (sort: ListSort) => void;
  // D-171：同じ画面にリストとまとめ表示の2つを置くので、読み上げの名前で分ける（「まとめ表示の並び順」）
  label?: string;
};

/**
 * SC-05-11・D-170（利用者が案から選んだ）：自分のリスト一覧の上の右端に置く、並び順の切り替え。
 * まとめ表示のカードにも、「まとめ表示」の見出しの右端に同じものを置く（SC-05-9・D-171）。
 * 押すとメニューを開き、更新日・作成日（それぞれ新しい順・古い順）と手動で並べ替えから選ぶ。
 * 選んだら閉じて、カードはすぐ並べ直す（保存は OwnListIndex が裏で送る）。
 */
export function ListSortMenu({ sort, onChange, label = "並び順" }: Props) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(container, open, close);

  // 開いたら、選んでいる並び順へカーソルを移す（矢印キーでほかを選べる）
  useEffect(() => {
    if (!open) return;
    container.current
      ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      ?.focus();
  }, [open]);

  // 選んでいる並び順を押し直しても知らせる。使い回した画面（D-148）は、読み直しが届くまで前に開いたときの並び順を出すので、
  // 同じに見えても保存の内容と違うことがある（Laravel は同じ並び順なら何も変えない）
  function choose(next: ListSort) {
    setOpen(false);
    button.current?.focus();
    onChange(next);
  }

  // 選択肢のまとまり（radiogroup）と同じく、上下の矢印キーで項目を移る（選ぶのは押したとき）
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const items = [
      ...(container.current?.querySelectorAll<HTMLElement>('[role="radio"]') ??
        []),
    ];
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[(index + step + items.length) % items.length]?.focus();
  }

  return (
    <div ref={container} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-muted press hover:bg-sunken"
      >
        <Icon name="sort" className="size-4" />
        <span className="sr-only">{label}：</span>
        {LIST_SORT_LABELS[sort]}
      </button>
      {open && (
        // 下のカードより手前に重ねる。右端をボタンにそろえる
        <div
          id={menuId}
          role="radiogroup"
          aria-label={label}
          onKeyDown={handleKeyDown}
          className="absolute right-0 z-30 mt-1 flex w-44 flex-col menu py-1"
        >
          {SECTIONS.map(({ heading, options }, index) => (
            <MenuSection key={options[0].value} divided={index > 0}>
              {heading && (
                // 見出しは見た目のまとまり。読み上げは各選択肢の名前（「更新日が新しい順」）で伝える
                <li
                  aria-hidden="true"
                  className="px-3 pt-1 pb-0.5 text-xs text-muted"
                >
                  {heading}
                </li>
              )}
              {options.map(({ value, label }) => {
                const selected = value === sort;
                return (
                  <li key={value}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={LIST_SORT_LABELS[value]}
                      onClick={() => choose(value)}
                      className={`${SORT_ITEM} ${selected ? "font-medium text-brand" : ""}`}
                    >
                      {/* 選んでいる並び順は、色だけでなく印でも示す */}
                      <span className="flex size-5 shrink-0 items-center justify-center">
                        {selected && <Icon name="check" />}
                      </span>
                      <span>{label}</span>
                    </button>
                  </li>
                );
              })}
            </MenuSection>
          ))}
        </div>
      )}
    </div>
  );
}
