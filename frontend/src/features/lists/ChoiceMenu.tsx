"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import { MenuSection } from "./ListMenu";

export type ChoiceSection<V> = {
  heading: string | null;
  // name は読み上げの名前。見出しと合わせて意味が伝わる選択肢（「新しい順」など）だけに付ける。
  // note は右端に控えめに出す補足（件数など）
  options: readonly {
    value: V;
    label: string;
    name?: string;
    note?: string;
  }[];
};

// 利用者の指示で、ほかのメニュー（MENU_ITEM）より詰める。指で押す端末は押せる高さ44px（D-73）を保ち、
// マウスの端末だけ行を低くする
const CHOICE_ITEM =
  "flex min-h-11 w-full items-center gap-2 px-3 text-left press hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-fine:min-h-9";

// 長いメニューと画面の端・開くボタンとの間に空ける幅と、空きが狭いときも保つ高さ（4項目ほど）
const LONG_MENU_MARGIN_PX = 12;
const LONG_MENU_MIN_HEIGHT_PX = 200;

type Props<V extends string | number | null> = {
  // メニューの読み上げの名前
  label: string;
  sections: readonly ChoiceSection<V>[];
  value: V;
  onChange: (value: V) => void;
  // 開くボタンの中身と見た目
  children: ReactNode;
  buttonClassName: string;
  // メニューの幅
  widthClassName: string;
  // 選択肢が多いメニュー。下に入りきらないときは広い方に開き、画面に収まらない分は中で動かす
  long?: boolean;
};

/**
 * 押すとその下に開いて、1つだけ選ぶ小さなメニュー。自分のリスト一覧（SC-05）の並び順（D-170・D-171）と
 * カテゴリーの絞り込み（D-206）で使う。選ぶと閉じてボタンへカーソルを戻す。外を押す・Esc でも閉じる。
 */
export function ChoiceMenu<V extends string | number | null>({
  label,
  sections,
  value,
  onChange,
  children,
  buttonClassName,
  widthClassName,
  long = false,
}: Props<V>) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(container, open, close);
  useMenuPlacement(open && long, menu, container);

  // 長いメニューは、向き（useMenuPlacement の data-up）を決めた後に、開いた側の空きに高さを合わせる。
  // 上に開いたとき、画面の上へはみ出した選択肢はスクロールしても見えず、押せなくなるため
  useLayoutEffect(() => {
    const menuElement = menu.current;
    const anchor = container.current?.getBoundingClientRect();
    if (!open || !long || !menuElement || !anchor) return;
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
    const room = menuElement.hasAttribute("data-up")
      ? anchor.top - viewTop
      : viewBottom - anchor.bottom;
    menuElement.style.maxHeight = `${Math.max(room - LONG_MENU_MARGIN_PX, LONG_MENU_MIN_HEIGHT_PX)}px`;
  }, [open, long]);

  // 開いたら、選んでいるものへカーソルを移す（矢印キーでほかを選べる）
  useEffect(() => {
    if (!open) return;
    container.current
      ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      ?.focus();
  }, [open]);

  function choose(next: V) {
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
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        // 下のカードより手前に重ねる。右端をボタンにそろえる
        <div
          ref={menu}
          id={menuId}
          role="radiogroup"
          aria-label={label}
          onKeyDown={handleKeyDown}
          className={`absolute right-0 z-30 mt-1 flex flex-col menu py-1 ${widthClassName} ${long ? "overflow-y-auto overscroll-contain data-up:bottom-full data-up:mt-0 data-up:mb-1" : ""}`}
        >
          {sections.map(({ heading, options }, index) => (
            <MenuSection key={String(options[0].value)} divided={index > 0}>
              {heading && (
                // 見出しは見た目のまとまり。読み上げは各選択肢の名前（「更新日が新しい順」）で伝える
                <li
                  aria-hidden="true"
                  className="px-3 pt-1 pb-0.5 text-xs text-muted"
                >
                  {heading}
                </li>
              )}
              {options.map((option) => {
                const selected = option.value === value;
                return (
                  <li key={String(option.value)}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={option.name}
                      onClick={() => choose(option.value)}
                      className={`${CHOICE_ITEM} ${selected ? "font-medium text-brand" : ""}`}
                    >
                      {/* 選んでいるものは、色だけでなく印でも示す */}
                      <span className="flex size-5 shrink-0 items-center justify-center">
                        {selected && <Icon name="check" />}
                      </span>
                      <span>{option.label}</span>
                      {option.note !== undefined && (
                        <span className="ml-auto pl-2 text-sm font-normal text-muted tabular-nums">
                          {option.note}
                        </span>
                      )}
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
