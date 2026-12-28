"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "@/components/Icon";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { useDismiss } from "@/components/useDismiss";
import { useMenuPlacement } from "@/components/useMenuPlacement";
import { SAVED_ITEMS_BUTTON_CLASS } from "./savedItemsButton";
import {
  SwipeDeleteRow,
  swipeActionsOf,
  useSwipeOpenRow,
} from "./SwipeDeleteRow";

// D-253：隠したグループの中の項目。押して開いたときに名前とチェックの状態を出す
export type HiddenGroupItem = { id: number; name: string; isChecked: boolean };

// D-250：隠した項目・グループの1行。グループは中の項目の数、グループの中の項目はそのグループ名を添える
export type HiddenEntry =
  | { kind: "group"; id: number; name: string; items: HiddenGroupItem[] }
  | { kind: "item"; id: number; name: string; groupName: string | null };

type Props = {
  // リストの並び（グループの順、その中は項目の順）で届く
  entries: HiddenEntry[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestore: (entry: HiddenEntry) => void;
  // D-257：再表示せずに削除する。reopenMenu は「…」から選んだときだけ渡す（確認を「キャンセル」したら「…」を開き直す、D-189）
  onDelete: (entry: HiddenEntry, reopenMenu?: () => void) => void;
  // D-257：グループの削除の確認を出している間は、確認を押しても一覧を閉じない（「キャンセル」で一覧に戻れるように）
  holdOpen?: boolean;
  // 開くボタンの id。隠した行にカーソルがあったときの移り先に使う
  toggleId: string;
  // 一覧の置き場所と幅。一覧はボタンの幅では狭いので、外側の基準（SC-07 は画面の下に固定した入れ物、
  // まとめ表示は各リストの下の行）に合わせて置く
  panelClassName: string;
};

/**
 * D-252（利用者が案から選んだ）：隠した項目・グループ（D-250）を、一覧の下ではなく、下の帯の「選んで追加」の左の
 * 小さなボタン（目に斜線のアイコンと件数）にまとめる。一覧の中で目立たせないため。形は「選んで追加」と同じ控えめな丸。
 * 読み上げとマウスを重ねたときの文は「隠した項目・グループ（n件）」（D-139 の四角と同じ考え、D-292）。
 * 押すと一覧を開き（下に入りきらなければ上に、D-125）、「再表示」で元の位置に出す。外を押す・Esc で閉じる。
 * D-257（利用者が案から選んだ）：再表示せずに削除もできる。リストの行と同じく、指の端末は行の左スワイプ、パソコンは行の右の「…」から。
 * 項目は確認せずに消して「元に戻す」を出し（D-140・D-255）、グループは中の項目ごと確認してから消す（D-105）
 */
export function HiddenEntriesButton({
  entries,
  open,
  onOpenChange,
  onRestore,
  onDelete,
  holdOpen = false,
  toggleId,
  panelClassName,
}: Props) {
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  // D-257：「…」を開いている行（item-ID・group-ID）。開けるのは1行だけ。開いている間は、外を押す・Esc でその「…」だけを閉じ、
  // 一覧は開いたままにする（Esc で一覧ごと閉じると、キーボードのカーソルの戻り先がなくなるため）
  const [menuKey, setMenuKey] = useState<string | null>(null);
  if (!open && menuKey !== null) setMenuKey(null);
  const rowMenuOpen =
    menuKey !== null &&
    entries.some((entry) => `${entry.kind}-${entry.id}` === menuKey);
  useDismiss(container, open && !holdOpen && !rowMenuOpen, close);
  useMenuPlacement(open, panel, container);
  // D-105：左スワイプでボタンを出せるのは1行だけ
  const { swipeProps } = useSwipeOpenRow();
  function menuProps(key: string): MenuProps {
    return {
      menuOpen: menuKey === key,
      onMenuOpenChange: (next) =>
        setMenuKey((current) =>
          next ? key : current === key ? null : current,
        ),
    };
  }
  const label = `隠した項目・グループ（${entries.length}件）`;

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
        {/* 「選んで追加」のしおりと同じく、文字の中心に合わせて0.5px下げる */}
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
                  swipe={swipeProps(`group-${entry.id}`)}
                  menu={menuProps(`group-${entry.id}`)}
                  onRestore={() => onRestore(entry)}
                  onDelete={(reopenMenu) => onDelete(entry, reopenMenu)}
                />
              ) : (
                <li
                  key={`item-${entry.id}`}
                  className="border-b border-line-soft last:border-b-0"
                >
                  <EntryRow
                    name={entry.name}
                    swipe={swipeProps(`item-${entry.id}`)}
                    menu={menuProps(`item-${entry.id}`)}
                    onRestore={() => onRestore(entry)}
                    onDelete={(reopenMenu) => onDelete(entry, reopenMenu)}
                  >
                    <p className="flex min-w-0 flex-1 flex-col py-1.5 wrap-break-word">
                      <span>{entry.name}</span>
                      {entry.groupName !== null && (
                        <span className="text-sm text-muted">
                          {entry.groupName}
                        </span>
                      )}
                    </p>
                  </EntryRow>
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

type SwipeProps = {
  swipeOpen: boolean;
  onSwipeOpenChange: (open: boolean) => void;
};

type MenuProps = {
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
};

/**
 * D-257：「隠した項目・グループ」の一覧の1行（項目・グループの見出し）。名前などの中身（children）と「再表示」、パソコンの「…」（削除）を並べ、
 * 指の端末では左スワイプで右端に赤い「削除」を出す（SC-07 の行と同じ、D-190）
 */
function EntryRow({
  name,
  swipe,
  menu: { menuOpen, onMenuOpenChange: setMenuOpen },
  onRestore,
  onDelete,
  children,
}: {
  name: string;
  swipe: SwipeProps;
  menu: MenuProps;
  onRestore: () => void;
  onDelete: (reopenMenu?: () => void) => void;
  children: ReactNode;
}) {
  // 「…」から選んだときだけ、確認の「キャンセル」で「…」を開き直す（D-189。指の端末には戻る先の「…」がない、D-190）
  const items = (fromMenu: boolean): RowMenuItem[] => [
    {
      key: "delete",
      label: "削除",
      icon: "trash",
      danger: true,
      swipe: { label: "削除", ariaLabel: `${name}を削除`, tone: "danger" },
      onSelect: () => onDelete(fromMenu ? () => setMenuOpen(true) : undefined),
    },
  ];

  return (
    <SwipeDeleteRow
      open={swipe.swipeOpen}
      onOpenChange={swipe.onSwipeOpenChange}
      disabled={menuOpen}
      actions={swipeActionsOf(items(false))}
      // 横の動きは左スワイプに使うので、一覧の中の縦のスクロールだけをブラウザに任せる
      className="touch-pan-y touch-pinch-zoom"
      contentClassName="flex items-center gap-3 bg-white py-1 pr-2 pl-4"
    >
      {children}
      <RestoreButton name={name} onRestore={onRestore} />
      <RowMenu
        label={`${name}の操作`}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        hideOnTouch
        items={items(true)}
      />
    </SwipeDeleteRow>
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
      aria-label={`${name}を再表示`}
      onClick={onRestore}
      className="shrink-0 btn-outline btn-sm"
    >
      再表示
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
 * D-253（利用者が案から選んだ）：隠したグループの行。名前を押すと、その下に中の項目を開く（もう一度押すとたたむ）。
 * 矢印はリストの見出しのたたむ矢印（D-110）と同じ向き・右側。一覧を閉じるとたたんだ状態に戻る（端末には覚えない）。
 * 中の項目は見るだけで、チェックの状態を丸の形で出す（押せない）。中身は画面が持っているので待たない
 */
function HiddenGroupRow({
  entry,
  swipe,
  menu,
  onRestore,
  onDelete,
}: {
  entry: Extract<HiddenEntry, { kind: "group" }>;
  swipe: SwipeProps;
  menu: MenuProps;
  onRestore: () => void;
  onDelete: (reopenMenu?: () => void) => void;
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
      <EntryRow
        name={entry.name}
        swipe={swipe}
        menu={menu}
        onRestore={onRestore}
        onDelete={onDelete}
      >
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
      </EntryRow>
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
