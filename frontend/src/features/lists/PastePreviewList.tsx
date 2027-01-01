"use client";

import { RowMenu } from "@/components/RowMenu";
import { trimLikeLaravel } from "@/features/auth/validation";
import { validateGroupName } from "@/features/grouping/validation";
import {
  groupFromItem,
  itemFromGroup,
  renameGroup,
  renameItem,
  type PasteDraft,
  type PasteGroup,
  type PasteItem,
} from "./pasteDraft";
import { removeItem } from "./previewDraft";
import { PreviewList, type PreviewLook, type PreviewRow } from "./PreviewList";
import { RenameField } from "./RenameField";
import { ITEM_NAME_MAX_LENGTH } from "./validation";

const LOOK: PreviewLook = {
  // D-167（利用者の指示）：ダイアログの大きさは変えず、残りの高さをこの一覧が使う。中身が増減しても、
  // 縦のスクロールバーが出入りしても幅が変わらないよう、スクロールバーの場所をいつも空けておく
  list: "min-h-24 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-line p-1 scrollbar-gutter-stable",
  group: "mt-1 first:mt-0",
  head: "",
  headRow: "pl-3 pointer-coarse:pr-3",
  groupItems: "",
  ungrouped: "pt-1",
};

type Props = {
  draft: PasteDraft;
  // 構成を変える。並べ替えの途中は続けて呼ぶので、今の構成から作り直す形で渡す
  onChange: (update: (current: PasteDraft) => PasteDraft) => void;
  // 今あるグループの名前（「今あるグループに追加」と出す）
  groupNames: readonly string[];
  // D-163：チェック済みの印のある項目があるときだけ、項目の行に四角を出す。keep のときだけ印の行にチェックを付ける
  showSquares: boolean;
  keep: boolean;
  // 追加している間は動かせず、操作も押せない
  disabled: boolean;
  openKey: string | null;
  onOpenKeyChange: (key: string | null) => void;
  editingKey: string | null;
  onEditingKeyChange: (key: string | null) => void;
  onDraggingChange: (dragging: boolean) => void;
  onError: (message: string) => void;
  onDeleteGroup: (group: PasteGroup, fromMenu: boolean) => void;
};

/**
 * SC-07-26・D-165（利用者が案から選んだ）：まとめて追加のプレビュー。並べ替え・スワイプ・「…」の動きは PreviewList にあり、
 * ここは行と見出しの中身だけを持つ
 */
export function PastePreviewList({
  draft,
  onChange,
  groupNames,
  showSquares,
  keep,
  disabled,
  onEditingKeyChange,
  ...list
}: Props) {
  // グループの名前は入力欄が確かめてから渡す（SC-07 と同じく、空・「未分類」・同じ名前はエラー、V-14）
  function commitGroupName(group: PasteGroup, value: string) {
    onEditingKeyChange(null);
    onChange((current) =>
      renameGroup(current, group.id, trimLikeLaravel(value)),
    );
  }

  // SC-07 の D-144 と同じく、空にして確定したらその行を外す
  function commitItemName(item: PasteItem, value: string) {
    const name = trimLikeLaravel(value);
    onEditingKeyChange(null);
    onChange((current) =>
      name === ""
        ? removeItem(current, item.id)
        : renameItem(current, item.id, name),
    );
  }

  function renderGroup(group: PasteGroup, row: PreviewRow) {
    const label = groupNames.includes(group.name)
      ? "今あるグループに追加"
      : "新しいグループ";
    return (
      <>
        {row.editing ? (
          <span className="flex min-w-0 flex-1 flex-col py-1">
            <RenameField
              label="グループ名"
              name={group.name}
              className="font-bold"
              validate={(value) =>
                validateGroupName(
                  value,
                  draft.groups
                    .filter((other) => other.id !== group.id)
                    .map((other) => other.name),
                )
              }
              onCommit={(value) => commitGroupName(group, value)}
            />
            <span className="text-xs text-muted">{label}</span>
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col py-2">
            {/* SC-07 と同じく、名前を押すと入力欄になる。押したまま動かすと並べ替え（D-109） */}
            <button
              type="button"
              disabled={disabled}
              onClick={row.startEditing}
              className="cursor-grab text-left font-bold wrap-break-word"
            >
              {group.name}
              <span className="sr-only">（名前を変更）</span>
            </button>
            <span className="text-xs text-muted">{label}</span>
            {group.truncated && <TruncatedNote />}
          </span>
        )}
        <RowMenu {...row.menu} />
      </>
    );
  }

  function renderItem(
    item: PasteItem,
    row: PreviewRow,
    group: PasteGroup | null,
  ) {
    return (
      <div
        className={`flex min-h-11 items-center gap-2 pointer-coarse:pr-3 ${group ? "pl-7" : "pl-3"}`}
      >
        {showSquares && <CheckSquare on={keep && item.checked} />}
        {row.editing ? (
          <span className="flex min-w-0 flex-1 flex-col py-1">
            <RenameField
              label="項目名"
              name={item.name}
              onCommit={(value) => commitItemName(item, value)}
            />
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col py-2">
            {/* SC-07 と同じく、名前を押すと入力欄になる。押したまま動かすと並べ替え（SC-07-8） */}
            <button
              type="button"
              disabled={disabled}
              onClick={row.startEditing}
              className="cursor-grab text-left wrap-break-word"
            >
              {item.name}
              {keep && item.checked && (
                <span className="sr-only">（チェック済み）</span>
              )}
              <span className="sr-only">（名前を変更）</span>
            </button>
            {item.truncated && <TruncatedNote />}
          </span>
        )}
        <RowMenu {...row.menu} />
      </div>
    );
  }

  function renderDragged(item: PasteItem) {
    return (
      <div className="flex min-h-11 items-center gap-2 pl-3 pointer-coarse:pr-3">
        {showSquares && <CheckSquare on={keep && item.checked} />}
        <span className="min-w-0 flex-1 py-2 wrap-break-word">{item.name}</span>
        {/* D-190：指の端末では元の行に「…」がないので出さない */}
        <span className="flex min-h-11 min-w-11 items-center justify-center text-xl text-muted pointer-coarse:hidden">
          …
        </span>
      </div>
    );
  }

  const hasGroups = draft.groups.length > 0;

  return (
    <PreviewList
      {...list}
      draft={draft}
      onChange={onChange}
      onSort={onChange}
      disabled={disabled}
      onEditingKeyChange={onEditingKeyChange}
      toGroup={groupFromItem}
      toItem={itemFromGroup}
      look={LOOK}
      renderItem={renderItem}
      renderGroup={renderGroup}
      renderDragged={renderDragged}
      // グループがあるときだけ「未分類」と出す。空なら置き場所の文を出す
      // （動かし始めてから出すと、ダイアログが伸びて真ん中に置き直され、行がずれて見えるため。利用者の報告）。
      // D-217：動かしている項目が入ったら文を消し、その場所を行のすき間にする（文と行は同じ高さ）
      ungroupedHead={
        hasGroups && (
          <p
            data-slide-key="ungrouped-label"
            className="px-3 pt-2 pb-1 text-xs text-muted"
            aria-hidden="true"
          >
            未分類
          </p>
        )
      }
      ungroupedFoot={
        hasGroups &&
        draft.ungrouped.length === 0 && (
          // 項目の行（44px＋下の線1px）と同じ高さにし、項目と入れ替わっても一覧の高さを変えない。
          // D-217：枠や色は付けない（入る場所は、ほかと同じく行のすき間で示す、D-216）
          <p
            data-slide-key="ungrouped-placeholder"
            className="flex min-h-11.25 items-center px-3 text-sm text-faint"
          >
            ここに置くと未分類になります
          </p>
        )
      }
    />
  );
}

function CheckSquare({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`check-square ${on ? "check-square-on" : ""}`}
    />
  );
}

function TruncatedNote() {
  return (
    <span className="text-xs text-muted">
      {ITEM_NAME_MAX_LENGTH}文字までにしました
    </span>
  );
}
