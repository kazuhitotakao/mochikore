"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import { SAVED_ITEMS_BUTTON_CLASS } from "./savedItemsButton";

// D-253：非表示のグループの中の項目。押して開いたときに名前とチェックの状態を出す
export type HiddenGroupItem = { id: number; name: string; isChecked: boolean };

// D-250：非表示にした項目・グループの1行。グループは中の項目の数、グループの中の項目はそのグループ名を添える
export type HiddenEntry =
  | { kind: "group"; id: number; name: string; items: HiddenGroupItem[] }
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
            {entries.map((entry) =>
              entry.kind === "group" ? (
                <HiddenGroupRow
                  key={`group-${entry.id}`}
                  entry={entry}
                  onRestore={() => onRestore(entry)}
                />
              ) : (
                <li
                  key={`item-${entry.id}`}
                  className="flex items-center gap-3 border-b border-line-soft py-1 pr-2 pl-4 last:border-b-0"
                >
                  <p className="flex min-w-0 flex-1 flex-col py-1.5 wrap-break-word">
                    <span>{entry.name}</span>
                    {entry.groupName !== null && (
                      <span className="text-sm text-muted">
                        {entry.groupName}
                      </span>
                    )}
                  </p>
                  <RestoreButton
                    name={entry.name}
                    onRestore={() => onRestore(entry)}
                  />
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function RestoreButton({
  name,
  onRestore,
}: {
  name: string;
  onRestore: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`${name}を表示に戻す`}
      onClick={onRestore}
      className="shrink-0 btn-outline btn-sm"
    >
      戻す
    </button>
  );
}

/**
 * D-253：開いたグループの行（中の項目まで）が見えるよう、スクロールする入れ物の中を動かす。内側から順に、一覧の中と、
 * その外の入れ物（まとめ表示の分割表示の上下、D-125。一覧が高くなって上がはみ出すと、リスト名の下に隠れる）。
 * 下へはみ出す分だけ動かすが、グループの行が上へ隠れるほどは動かさない。ページ全体はスクロールしない
 * （SC-07 の一覧は画面の下に固定した入れ物の上に開くので、動かしても見え方は変わらない）
 */
function revealRow(row: HTMLElement) {
  const viewport = window.visualViewport;
  const viewTop = viewport?.offsetTop ?? 0;
  const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
  for (
    let node = row.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY !== "auto" && overflowY !== "scroll") continue;
    const rowBox = row.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const top = Math.max(box.top, viewTop);
    const bottom = Math.min(box.bottom, viewBottom);
    if (rowBox.top < top) node.scrollTop -= top - rowBox.top;
    else if (rowBox.bottom > bottom)
      node.scrollTop += Math.min(rowBox.bottom - bottom, rowBox.top - top);
  }
}

/**
 * D-253（利用者が案から選んだ）：非表示のグループの行。名前を押すと、その下に中の項目を開く（もう一度押すとたたむ）。
 * 矢印はリストの見出しのたたむ矢印（D-110）と同じ向き・右側。一覧を閉じるとたたんだ状態に戻る（端末には覚えない）。
 * 中の項目は見るだけで、チェックの状態を丸の形で出す（押せない）。中身は画面が持っているので待たない
 */
function HiddenGroupRow({
  entry,
  onRestore,
}: {
  entry: Extract<HiddenEntry, { kind: "group" }>;
  onRestore: () => void;
}) {
  const [open, setOpen] = useState(false);
  const itemsId = useId();
  const row = useRef<HTMLLIElement>(null);
  const count = entry.items.length;

  useEffect(() => {
    if (open && row.current) revealRow(row.current);
  }, [open]);
  const heading = (
    <span className="flex min-w-0 flex-col wrap-break-word">
      <span className="font-bold">{entry.name}</span>
      <span className="text-sm text-muted">{`グループ・${count}件`}</span>
    </span>
  );

  return (
    <li ref={row} className="border-b border-line-soft last:border-b-0">
      <div className="flex items-center gap-3 py-1 pr-2 pl-4">
        {/* 中の項目がないグループは開くものがないので、押せる形にしない */}
        {count === 0 ? (
          <p className="flex min-w-0 flex-1 py-1.5">{heading}</p>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={itemsId}
            onClick={() => setOpen(!open)}
            className="-my-1 -ml-2 flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg py-2.5 pr-1 pl-2 text-left press-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {heading}
            <Icon
              name="chevron"
              className={`size-5 shrink-0 text-muted transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
            />
          </button>
        )}
        <RestoreButton name={entry.name} onRestore={onRestore} />
      </div>
      {count > 0 && (
        <ul
          id={itemsId}
          hidden={!open}
          aria-label={`${entry.name}の項目`}
          className="pr-4 pb-2 pl-5"
        >
          {entry.items.map((item) => (
            <li key={item.id} className="flex items-start gap-2.5 py-1">
              {/* チェック欄の形（D-192）。見るだけなので押せない */}
              <span
                aria-hidden="true"
                className={`mt-[0.3em] flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${item.isChecked ? "border-brand bg-brand text-white" : "border-line-strong"}`}
              >
                {item.isChecked && <Icon name="check" className="size-3" />}
              </span>
              <span className="min-w-0 wrap-break-word">
                {item.name}
                {item.isChecked && (
                  <span className="sr-only">（チェック済み）</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
