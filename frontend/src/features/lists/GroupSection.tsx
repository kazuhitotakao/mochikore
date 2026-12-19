"use client";

import { useDroppable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Icon } from "@/components/Icon";
import { LimitedInput } from "@/components/LimitedInput";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { trimLikeLaravel } from "@/features/auth/validation";
import {
  GROUP_NAME_MAX_LENGTH,
  validateGroupName,
} from "@/features/grouping/validation";
import { clientApi } from "@/lib/api/client";
import type { PackingListGroup } from "@/types/api";
import { isNotFound, itemErrorMessage } from "./itemErrors";
import { ITEM_NAME_FIELD } from "./ItemRow";
import { sectionId } from "./itemSorting";
import { SwipeDeleteRow, swipeActionsOf } from "./SwipeDeleteRow";

type Props = {
  // null は未分類
  groupId: number | null;
  title: string;
  // SC-07-6：画面に出している持ち物の数（D-95）。見出しに出すのは、たたんだときだけ（D-110）
  count: number;
  // 並べ替えの保存中は動かさない
  sortDisabled: boolean;
  allChecked: boolean;
  // D-106：空のグループも押せる。送信中は押せない
  checkDisabled: boolean;
  onToggleCheck: () => void;
  // D-105：名前付きグループの見出しを左スワイプで削除する。開けるのは1行だけなので、開閉は親が持つ。
  // 削除は確認してから、中の持ち物ごと消す（親が確認を出す）。D-190：指の端末では「…」の操作も同じスワイプに並べる
  swipeOpen?: boolean;
  onSwipeOpenChange?: (open: boolean) => void;
  swipeDisabled?: boolean;
  onSwipeDelete?: () => void;
  // D-109：見出しの名前を押して変える。同じリストのほかのグループ名は、同名の確認（V-14）に使う
  otherGroupNames?: readonly string[];
  onRenamed?: (group: PackingListGroup) => void;
  onRepeatItems?: () => void;
  repeatingItems?: boolean;
  // D-236：「自分だけ」のグループ。名前の後ろに鍵の印を出し、同じメニュー・左スワイプでみんなで共有と切り替える。
  // 新しく「自分だけ」にできるのは共同編集中のリストだけ（canMakePrivate）。共有に戻すのはいつでもできる
  isPrivate?: boolean;
  canMakePrivate?: boolean;
  onTogglePrivate?: () => void;
  // D-166：同じメニューの「項目にする」。見出しを項目にし、中の項目と一緒にグループに入っていない項目の最後へ移す
  onConvertToItem?: () => void;
  // D-172：同じメニューの「よく使うグループに保存」。名前と中の項目（繰り返し利用の設定も、D-243）を保存するダイアログ（SC-07-27）を開く
  onSaveAsFavorite?: (backToMenu: () => void) => void;
  // D-250：同じメニュー・左スワイプの「非表示」。見出しも中の項目も一覧から外すのは親。渡さなければ出さない
  onHide?: () => void;
  // D-110：見出しの右端の矢印でたたむ・開く。たたんだときに出さない持ち物は、親が children から外す
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  // 見出しの階層。SC-07 はリスト名（h1）の下なので2、まとめ表示（SC-20、D-124）はリスト名（h2）の下なので3
  headingLevel?: 2 | 3;
  children: ReactNode;
};

const HEADING = "font-bold wrap-break-word";

/**
 * SC-07-6：グループの見出しと、その中の持ち物。
 * グループは見出しをつかんで動かし、中の持ち物ごと順番を変える（D-98）。未分類は最後のまま動かさない。
 * 利用者の指示で、一部チェックの横線は出さず、全件チェック直後の猶予中だけ元に戻せる（D-99を変更）。
 */
export function GroupSection(props: Props) {
  return props.groupId === null ? (
    <UngroupedSection {...props} />
  ) : (
    <SortableGroupSection {...props} groupId={props.groupId} />
  );
}

function SortableGroupSection({
  groupId,
  title,
  count,
  sortDisabled,
  allChecked,
  checkDisabled,
  onToggleCheck,
  swipeOpen = false,
  onSwipeOpenChange = () => {},
  swipeDisabled = false,
  onSwipeDelete = () => {},
  otherGroupNames = [],
  onRenamed = () => {},
  onRepeatItems,
  repeatingItems = false,
  isPrivate = false,
  canMakePrivate = false,
  onTogglePrivate = () => {},
  onConvertToItem = () => {},
  onSaveAsFavorite = () => {},
  onHide,
  collapsed = false,
  onToggleCollapsed = () => {},
  headingLevel = 2,
  children,
}: Props & { groupId: number }) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const errorId = useId();
  const contentId = useId();
  const nameButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [nameError, setNameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  // 入力欄が消えるときの blur や、Enter と欄外の重なりで二重に送らないよう、状態の反映を待たずに判定する（D-73）
  const editingNow = useRef(false);
  const renameInFlight = useRef(false);
  // Enter・Esc で入力を終えたときだけ名前のボタンへカーソルを戻す。欄外を押したときは移った先を保つ
  const focusNameAfterEdit = useRef(false);
  // D-166（利用者が案から選んだ）：たたむ矢印の左のボタンは、「全項目に繰り返しを設定」（D-243）「項目にする」などのメニューを開く
  // （持ち物の行の「…」と同じ components/RowMenu、SC-07-10）
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (editing || !focusNameAfterEdit.current) return;
    focusNameAfterEdit.current = false;
    nameButton.current?.focus();
  }, [editing]);

  function startEditing() {
    editingNow.current = true;
    setDraft(title);
    setNameError(null);
    setEditing(true);
  }

  function finishEditing(restoreFocus: boolean) {
    editingNow.current = false;
    focusNameAfterEdit.current = restoreFocus;
    setNameError(null);
    setEditing(false);
  }

  // D-109・SC-07-6：入力を確定したら API-44 で保存する。持ち物の名前（SC-07-8）と同じ流れ
  async function saveName(restoreFocus: boolean) {
    if (!editingNow.current || renameInFlight.current) return;

    // 変わっていなければ送らずに戻す
    if (trimLikeLaravel(draft) === title) {
      finishEditing(restoreFocus);
      return;
    }

    const invalid = validateGroupName(draft, otherGroupNames);
    if (invalid) {
      setNameError(invalid);
      return;
    }

    renameInFlight.current = true;
    setRenaming(true);
    setNameError(null);
    try {
      const saved = await clientApi<PackingListGroup>(`/groups/${groupId}`, {
        method: "PATCH",
        body: { name: draft },
      });
      onRenamed(saved);
      finishEditing(restoreFocus);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // ほかの画面でグループが消えていたら、最新の内容を読み直す
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      // 共通10：失敗しても入力中の名前は残す。同名などは V-14 の文を出す
      setNameError(itemErrorMessage(failure));
    } finally {
      renameInFlight.current = false;
      setRenaming(false);
    }
  }

  function handleNameKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 日本語の変換を確定する Enter では保存しない
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void saveName(true);
    }
    if (event.key === "Escape" && !renameInFlight.current) {
      event.preventDefault();
      finishEditing(true);
    }
  }

  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: sectionId(groupId),
    data: { groupId },
    // 名前を入力している間は並べ替えない
    disabled: sortDisabled || editing,
    attributes: { role: "heading", roleDescription: "並べ替えできるグループ" },
  });

  // D-166・D-172：見出しの「…」の項目。D-190（利用者の指示）：指の端末では「…」を出さず、同じ項目と「削除」を
  // 左スワイプのボタンに並べる。backToMenu は「よく使うグループに保存」をキャンセルしたときに「…」を開き直す（D-189）。
  // スワイプから開いたときは開き直さない
  function headingActions(backToMenu: () => void): RowMenuItem[] {
    return [
      ...(onRepeatItems
        ? [
            {
              key: "repeat-items",
              label: "全項目に繰り返しを設定",
              icon: "repeat",
              disabled: repeatingItems,
              swipe: {
                label: "繰り返し",
                ariaLabel: `${title}の全項目に繰り返しを設定`,
                tone: "deep",
              },
              onSelect: onRepeatItems,
            } satisfies RowMenuItem,
          ]
        : []),
      // D-236：押すとすぐ切り替える。言葉は押した後の状態を示す
      ...(isPrivate
        ? [
            {
              key: "privacy",
              label: "みんなで共有にする",
              icon: "people",
              swipe: {
                label: "共有",
                ariaLabel: `${title}をみんなで共有にする`,
                tone: "deep",
              },
              onSelect: onTogglePrivate,
            } satisfies RowMenuItem,
          ]
        : canMakePrivate
          ? [
              {
                key: "privacy",
                label: "自分だけにする",
                icon: "lock",
                swipe: {
                  label: "自分だけ",
                  ariaLabel: `${title}を自分だけにする`,
                  tone: "deep",
                },
                onSelect: onTogglePrivate,
              } satisfies RowMenuItem,
            ]
          : []),
      // D-236：「自分だけ」のグループは項目にできない（項目はグループの外へ出て、ほかのメンバーにも見えるため）
      ...(isPrivate
        ? []
        : [
            {
              key: "item",
              label: "項目にする",
              icon: "item",
              // D-190：スワイプのボタンは短く（利用者の指示）。項目の「グループ」と対にする
              swipe: {
                label: "項目",
                ariaLabel: `${title}を項目にする`,
                tone: "brand",
              },
              // 並べ替え・グループの変更を保存している間は、続けて構成を変えない
              disabled: sortDisabled,
              onSelect: onConvertToItem,
            } satisfies RowMenuItem,
          ]),
      {
        key: "save",
        label: "よく使うグループに保存",
        icon: "save",
        swipe: {
          label: "保存",
          ariaLabel: `${title}をよく使うグループに保存`,
          tone: "muted",
        },
        onSelect: () => onSaveAsFavorite(backToMenu),
      },
      // D-250（利用者が案から選んだ）：左スワイプでは削除のすぐ前に置く。一覧の下の「非表示」から戻せる
      ...(onHide
        ? [
            {
              key: "hide",
              label: "非表示にする",
              icon: "eye-off",
              swipe: {
                label: "非表示",
                ariaLabel: `${title}を非表示にする`,
                tone: "deep",
              },
              onSelect: onHide,
            } satisfies RowMenuItem,
          ]
        : []),
    ];
  }

  return (
    <section
      ref={setNodeRef}
      id={sectionId(groupId)}
      aria-label={title}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex flex-col gap-1 rounded bg-background ${isDragging ? "relative z-10 shadow-md" : ""}`}
    >
      {/* 横の動きは左スワイプ（D-105）に使うので、ブラウザには縦のスクロールと拡大だけを任せる。
          赤い「削除」を見出しの薄い背景と同じ幅・角丸にそろえる */}
      {/* 見出しだけを薄く塗り、持ち物の行と見分けられるようにする（利用者の指示）。
          持ち物の行と同じ高さ（文字の大きさが小のときは44px、中は52px、大は60px、D-135・D-153）にし、赤い「削除」の縦幅もそろえる（D-105）。
          ドラッグ中・並べ替えの保存中・送信中・名前の入力中・メニューを開いている間は横に引かない */}
      <SwipeDeleteRow
        open={swipeOpen}
        onOpenChange={onSwipeOpenChange}
        disabled={
          swipeDisabled ||
          sortDisabled ||
          editing ||
          menuOpen ||
          active !== null
        }
        actions={[
          ...swipeActionsOf(headingActions(() => {})),
          // 見出しの削除はスワイプだけ（パソコンは項目を整理 SC-09 から）。長く引いて離したときも、確認してから消す
          {
            key: "delete",
            label: "削除",
            ariaLabel: `${title}と中の項目を削除`,
            icon: "trash",
            tone: "danger",
            onSelect: onSwipeDelete,
          },
        ]}
        className="-mx-2 touch-pan-y touch-pinch-zoom rounded-lg"
        contentClassName="flex min-h-11 items-center gap-2 rounded-lg bg-brand-soft px-2 large:min-h-13 xlarge:min-h-15"
      >
        <GroupCheckbox
          title={title}
          checked={allChecked}
          disabled={checkDisabled}
          onToggle={onToggleCheck}
        />
        {/* 見出しそのものを持ち手にする。持ち手のマークは出さない（D-03） */}
        <Heading
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-level={headingLevel}
          className={`flex min-w-0 flex-1 cursor-grab touch-pan-y touch-pinch-zoom items-center gap-1 select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${HEADING}`}
        >
          {editing ? (
            // D-143：上限を超える文字は入らない。名前を押して始めた編集なので、カーソルは入れる
            <LimitedInput
              maxChars={GROUP_NAME_MAX_LENGTH}
              type="text"
              value={draft}
              autoFocus
              // 送信中は書き換えさせず、保存した名前と入力がずれないようにする
              readOnly={renaming}
              aria-label="グループ名"
              aria-invalid={Boolean(nameError)}
              aria-describedby={errorId}
              onChange={(event) => {
                setDraft(event.target.value);
                setNameError(null);
              }}
              onKeyDown={handleNameKeyDown}
              // エラーを出している間は、ほかを押しただけでは送り直さない
              onBlur={() => {
                if (!nameError) void saveName(false);
              }}
              className={`${ITEM_NAME_FIELD} font-bold`}
            />
          ) : (
            // D-109：持ち物の名前（SC-07-8）と同じく、押すと入力欄になる。押したまま動かすと並べ替え
            <button
              ref={nameButton}
              type="button"
              onClick={startEditing}
              className="min-w-0 cursor-grab text-left font-bold wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl"
            >
              {title}
              {/* D-236：「自分だけ」のグループの印。名前の最後の文字に続けて置き、折り返しても名前から離さない */}
              {isPrivate && (
                <Icon
                  name="lock"
                  className="ml-1 inline-block size-4 -translate-y-px align-middle text-muted large:size-[1.125rem] xlarge:size-5"
                />
              )}
              {isPrivate && <span className="sr-only">（自分だけ）</span>}
              <span className="sr-only">（名前を変更）</span>
            </button>
          )}
          {/* D-110（利用者の指示）：件数は、中の持ち物が見えないたたんだときだけ薄い色で出す。
                開いているときは持ち物が並んでいるので出さない。
                右のボタンと矢印は h2 の外にあるので、件数の有無で位置は変わらない */}
          {collapsed && (
            <span className="shrink-0 text-sm font-normal whitespace-nowrap text-faint xsmall:text-xs large:text-base xlarge:text-lg">
              （{count}件）
            </span>
          )}
        </Heading>
        <RowMenu
          label={`${title}の操作`}
          open={menuOpen}
          onOpenChange={setMenuOpen}
          className="-mr-2 shrink-0"
          triggerClassName="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted press-soft hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          hideOnTouch
          items={headingActions(() => setMenuOpen(true))}
        />
        {/* D-110（利用者の指示）：名前を押すと名前の編集になるので、たたむ操作は右端の矢印に分ける。
              持ち物の行の「…」と同じ列・大きさ（44px）。開いているときは下向き、たたんだときは右向き */}
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={contentId}
          aria-label={collapsed ? `${title}を開く` : `${title}をたたむ`}
          onClick={onToggleCollapsed}
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-brand press-soft hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <Icon
            name="chevron"
            className={`size-5 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}
          />
        </button>
      </SwipeDeleteRow>
      {nameError && (
        <p id={errorId} role="alert" className="px-2 text-sm text-danger">
          {nameError}
        </p>
      )}
      <div id={contentId} className="flex flex-col">
        {children}
      </div>
    </section>
  );
}

// 見出しは置かず、先頭直前の余白も移動先に含める。負の余白と内側の余白で表示位置は保つ。
function UngroupedSection({ children }: Pick<Props, "children">) {
  const { setNodeRef } = useDroppable({
    id: sectionId(null),
    data: { groupId: null },
  });

  return (
    <section
      ref={setNodeRef}
      aria-label="グループに入っていない項目"
      className="-mt-3 flex flex-col gap-1 rounded pt-3"
    >
      {children}
    </section>
  );
}

function GroupCheckbox({
  title,
  checked,
  disabled,
  onToggle,
}: {
  title: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={`${title}の項目をまとめてチェック`}
      onChange={onToggle}
      // D-135・D-153：文字の大きさが「中」「大」のときは、持ち物の行と同じくチェック欄も大きくする
      className="size-5 shrink-0 large:size-6 xlarge:size-7"
    />
  );
}
