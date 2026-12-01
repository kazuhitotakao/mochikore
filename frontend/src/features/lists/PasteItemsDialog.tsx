"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { SwitchIndicator } from "@/components/SwitchIndicator";
import { openModal } from "@/components/openModal";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PasteItemsResult } from "@/types/api";
import { ITEM_LIMIT_MESSAGE, itemAdditionLimitMessage } from "./itemErrors";
import { PastePreviewList } from "./PastePreviewList";
import {
  allItems,
  draftFromRows,
  toPastePayload,
  type PasteDraft,
} from "./pasteDraft";
import { MAX_PASTED_ITEMS, parsePastedText } from "./pasteText";

// 1つのリストのグループ（D-57・V-14）と、削除していない項目（D-97）の上限。Laravel と同じ
const MAX_GROUPS = 20;
const MAX_ITEMS_PER_LIST = 2000;

type Props = {
  listId: number;
  // 貼り付けた文（まだどこにも入れていない）
  text: string;
  // 今あるグループの名前。同じ名前（完全一致）の見出しはそのグループの最後に入る
  groupNames: readonly string[];
  // 今の削除していない項目の数（安全上限を先に確かめる）
  itemCount: number;
  onAdded: (result: PasteItemsResult) => void;
  // 「分けずに1件として貼る」。今までどおり追加欄に貼る
  onPasteAsOne: () => void;
  onCancel: () => void;
};

/**
 * SC-07-26・D-161（利用者の指示）：追加欄に2行以上を貼り付けたときの「まとめて追加」。
 * 読み取ったグループと項目を SC-07 と同じ形（グループが上・グループなしが下、D-165）で並べ、
 * 長押しで動かす・重ねてグループにする・名前を押して変える・行の「…」（「グループにする／項目にする」「外す」）で直してから、
 * API-74 で1回で追加する。保存できてから一覧に出す（グループも作るので待たずには出さない）。
 * 外枠を押しても閉じない（直した内容をなくさないため、D-164）。
 */
export function PasteItemsDialog({
  listId,
  text,
  groupNames,
  itemCount,
  onAdded,
  onPasteAsOne,
  onCancel,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const summaryId = useId();
  const keepHintId = useId();
  const [draft, setDraft] = useState<PasteDraft>(() =>
    draftFromRows(parsePastedText(text)),
  );
  // 操作を出している行（「…」を押した行）と、名前を変えている行
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // D-163（利用者の指示）：行の頭のチェック済みの印（☑ など）をチェック状態として引き継ぐか。初めはオフ（全部チェックなし）
  const [keepChecks, setKeepChecks] = useState(false);
  // D-165：行を動かしている間か。その間の Esc は並べ替えだけをやめ、ダイアログは閉じない
  const dragging = useRef(false);
  const escapedWhileDragging = useRef(false);

  // D-165（利用者の報告）：開いたときの上端の位置。中身が増えたり減ったりしても上端を動かさず、下の端だけを動かす
  // （真ん中に置き直すと、動かしている行や押した行がずれて見えるため）
  const [anchor, setAnchor] = useState<{ top: number; width: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    openModal(ref.current);
  }, []);

  // 開いた直後（真ん中に置いた位置）と、画面の幅が変わった（向きを変えた）後に測る。
  // 文字の欄でキーボードが出入りしても幅は変わらないので、測り直さない
  useLayoutEffect(() => {
    if (anchor !== null || !ref.current?.open) return;
    setAnchor({
      top: ref.current.getBoundingClientRect().top,
      width: window.innerWidth,
    });
  }, [anchor]);

  useEffect(() => {
    if (anchor === null) return;
    const { width } = anchor;
    function remeasure() {
      if (window.innerWidth !== width) setAnchor(null);
    }
    window.addEventListener("resize", remeasure);
    return () => window.removeEventListener("resize", remeasure);
  }, [anchor]);

  // 並べ替え（dnd-kit）が Esc を受け取ってやめる前に覚えておく。ダイアログの cancel はその後に同じ処理の中で届く。
  // マウスで動かしている間はカーソルがダイアログの外（body）にあることがあるので、window で先に受ける
  useEffect(() => {
    function rememberEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || !dragging.current) return;
      escapedWhileDragging.current = true;
      window.setTimeout(() => {
        escapedWhileDragging.current = false;
      }, 0);
    }
    window.addEventListener("keydown", rememberEscape, true);
    return () => window.removeEventListener("keydown", rememberEscape, true);
  }, []);

  // チェック済みの印のある項目があるときだけ、引き継ぐかを選べる。外して印がなくなったら、引き継がないのと同じ
  const hasCheckedMarks = allItems(draft).some((item) => item.checked);
  const keep = hasCheckedMarks && keepChecks;
  const payload = toPastePayload(draft, keep);
  const adding =
    payload.items.length +
    payload.groups.reduce((sum, group) => sum + group.items.length, 0);
  const newGroups = payload.groups.filter(
    (group) => !groupNames.includes(group.name),
  ).length;
  const checkedCount = [
    ...payload.items,
    ...payload.groups.flatMap((group) => group.items),
  ].filter((item) => item.is_checked).length;
  const details = [
    checkedCount > 0 && `チェック済み${checkedCount}件`,
    newGroups > 0 && `新しいグループ${newGroups}つ`,
  ].filter(Boolean);

  // V-34：サーバーと同じ条件を先に確かめ、超えるときは理由を出して「追加」を押せなくする（利用者の指示）
  const problem =
    adding > MAX_PASTED_ITEMS
      ? `一度に追加できるのは${MAX_PASTED_ITEMS}件までです（今は${adding}件）。要らない行を外してください。`
      : groupNames.length + newGroups > MAX_GROUPS
        ? `グループは${MAX_GROUPS}個までです。新しいグループを${groupNames.length + newGroups - MAX_GROUPS}つ減らしてください（「項目にする」か「外す」）。`
        : itemCount + adding > MAX_ITEMS_PER_LIST
          ? ITEM_LIMIT_MESSAGE
          : null;
  const empty = adding === 0 && payload.groups.length === 0;

  function changeDraft(update: (current: PasteDraft) => PasteDraft) {
    setError(null);
    setDraft(update);
  }

  async function submit() {
    if (sending || problem || empty) return;
    setSending(true);
    setError(null);
    try {
      const result = await clientApi<PasteItemsResult>(
        `/lists/${listId}/items/paste`,
        { method: "POST", body: payload },
      );
      onAdded(result);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        // リストが消えた・メンバーから外された。読み直すと「ページが見つかりません」になる
        router.refresh();
        onCancel();
        return;
      }
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      onCancel={(event) => {
        event.preventDefault();
        // 行を動かしている間の Esc は、並べ替えだけをやめる（動かす前に戻る）
        if (escapedWhileDragging.current) {
          escapedWhileDragging.current = false;
          return;
        }
        // 名前を変えている間の Esc は、名前の変更だけを取りやめる
        if (editingKey !== null) {
          setEditingKey(null);
          return;
        }
        // D-164：行の操作を出している間の Esc は、操作の並びだけを閉じる（直した内容をなくさないため）
        if (openKey !== null) {
          setOpenKey(null);
          return;
        }
        if (!sending) onCancel();
      }}
      // D-164（利用者の指示）：プレビューで直した内容をなくさないよう、外枠を押しても閉じない（共通5の例外）。
      // 閉じるのは「キャンセル」と Esc だけ
      style={
        anchor
          ? {
              marginTop: anchor.top,
              marginBottom: "auto",
              maxHeight: `calc(100dvh - ${anchor.top}px - 1rem)`,
            }
          : undefined
      }
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50"
    >
      <div className="flex flex-col gap-3">
        <h2 id={titleId} className="text-lg font-bold">
          まとめて追加
        </h2>
        <p id={summaryId} role="status">
          {empty ? (
            "追加する項目がありません。"
          ) : adding > 0 ? (
            <>
              {adding}件を追加します。
              {/* 内訳は次の行に小さく出す（狭い画面で途中で折り返したり、はみ出したりしないように） */}
              {details.length > 0 && (
                <span className="block text-sm text-muted">
                  {details.join("・")}
                </span>
              )}
            </>
          ) : (
            `新しいグループを${newGroups}つ作ります。`
          )}
        </p>
        {problem && <p className="text-sm text-danger">{problem}</p>}

        {/* D-163（利用者の指示）：チェック済みの印のある行があるときだけ出す。押すとすぐプレビューの四角と件数が変わる */}
        {hasCheckedMarks && (
          <div className="flex flex-col">
            <button
              type="button"
              role="switch"
              aria-checked={keepChecks}
              aria-describedby={keepHintId}
              disabled={sending}
              onClick={() => {
                setError(null);
                setKeepChecks((current) => !current);
              }}
              className="group flex min-h-11 items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
            >
              <span>チェック状態を引き継ぐ</span>
              <SwitchIndicator on={keepChecks} />
            </button>
            <p id={keepHintId} className="text-sm text-muted">
              行の頭が「☑」「✓」「-
              [x]」などの項目を、チェック済みで追加します。
            </p>
          </div>
        )}

        {/* 読み取った構成。SC-07 と同じく見出しは薄い緑の地、グループの中の項目は1段右（D-73）。グループなしは下（D-165） */}
        {(draft.groups.length > 0 || draft.ungrouped.length > 0) && (
          <PastePreviewList
            draft={draft}
            onChange={changeDraft}
            groupNames={groupNames}
            showSquares={hasCheckedMarks}
            keep={keep}
            disabled={sending}
            openKey={openKey}
            onOpenKeyChange={setOpenKey}
            editingKey={editingKey}
            onEditingKeyChange={setEditingKey}
            onDraggingChange={(value) => {
              dragging.current = value;
            }}
          />
        )}

        <button
          type="button"
          onClick={onPasteAsOne}
          disabled={sending}
          className="tap-target self-start text-link text-sm"
        >
          分けずに1件として貼る
        </button>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <div className="mt-1 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            className="btn-outline"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={sending || Boolean(problem) || empty}
            className="btn-primary"
          >
            {sending
              ? "追加中…"
              : adding > 0
                ? `${adding}件を追加`
                : "グループを作る"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

// C-04・C-06：サーバーの理由をダイアログの上に1文で出す。構成は残し、自動では送り直さない
function errorMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (failure.code === "validation_error") {
    const first = Object.values(failure.errors)[0]?.[0];
    return first ?? failure.message;
  }
  return itemAdditionLimitMessage(failure) ?? NETWORK_ERROR_MESSAGE;
}
