"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { SwitchIndicator } from "@/components/SwitchIndicator";
import { openModal } from "@/components/openModal";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { fullViewportHeight } from "@/lib/screenKeyboard";
import type { PasteItemsResult } from "@/types/api";
import { ITEM_LIMIT_MESSAGE, itemAdditionLimitMessage } from "./itemErrors";
import { groupKey, PastePreviewList } from "./PastePreviewList";
import {
  allItems,
  draftFromRows,
  dropGroup,
  toPastePayload,
  type PasteDraft,
  type PasteGroup,
} from "./pasteDraft";
import { MAX_PASTED_ITEMS, parsePastedText } from "./pasteText";
import { groupDeleteMessage } from "./SwipeDeleteRow";

// 1つのリストのグループ（D-57・V-14）と、削除していない項目（D-97）の上限。Laravel と同じ
const MAX_GROUPS = 20;
const MAX_ITEMS_PER_LIST = 2000;

// D-167：ダイアログの高さは画面の上下に16pxずつ空けた残り。大きな画面でも720pxまでにする
const DIALOG_MARGIN = 16;
const MAX_DIALOG_HEIGHT = 720;

type DialogFrame = { top: number; height: number; width: number };

function dialogFrame(): DialogFrame {
  // キーボードを除かない画面全体の高さで決める（window.innerHeight をそのまま使わない）。
  // このダイアログは追加欄に貼り付けた直後、キーボードが出たまま開く。iPhone はその間 innerHeight が縮むので、
  // その高さで決めると、キーボードが閉じた後も画面の3分の2ほどの高さのままになる（利用者の報告、iPhone SE2）
  const screenHeight = fullViewportHeight();
  const height = Math.min(screenHeight - 2 * DIALOG_MARGIN, MAX_DIALOG_HEIGHT);
  return {
    top: Math.max(DIALOG_MARGIN, (screenHeight - height) / 2),
    height,
    width: window.innerWidth,
  };
}

type Props = {
  listId: number;
  // 貼り付けた文（まだどこにも入れていない）
  text: string;
  // D-247：グループの中の追加欄に貼り付けたときの、そのグループの名前。見出しのない行はこのグループに入れる
  intoGroupName?: string;
  // 今あるグループの名前。同じ名前（完全一致）の見出しはそのグループの最後に入る
  groupNames: readonly string[];
  // 今の削除していない項目の数（安全上限を先に確かめる）
  itemCount: number;
  onAdded: (result: PasteItemsResult) => void;
  // 「分けずに1件として貼る」。今までどおり追加欄に貼る
  onPasteAsOne: () => void;
  // byEscape：Esc で閉じたとき。追加欄が閉じても、カーソルをなくさない（D-297）
  onCancel: (byEscape?: boolean) => void;
};

/**
 * SC-07-26・D-161（利用者の指示）：追加欄に2行以上を貼り付けたときの「まとめて追加」。
 * 読み取ったグループと項目を SC-07 と同じ形（グループが上・未分類が下、D-165）で並べ、
 * 長押しで動かす・名前を押して変える・左スワイプで削除・行の「…」（「グループにする／項目にする」「削除」）で直してから
 * （SC-07 と同じ操作感、D-168）、
 * API-74 で1回で追加する。保存できてから一覧に出す（グループも作るので待たずには出さない）。
 * 外枠を押しても閉じない（直した内容をなくさないため、D-164）。
 */
export function PasteItemsDialog({
  listId,
  text,
  intoGroupName,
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
  const [draft, setDraft] = useState<PasteDraft>(() =>
    draftFromRows(parsePastedText(text), intoGroupName),
  );
  // 操作を出している行（「…」を押した行）と、名前を変えている行
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // D-163（利用者の指示）：行の頭のチェック済みの印（☑ など）をチェック状態として引き継ぐか。初めはオフ（全部チェックなし）
  const [keepChecks, setKeepChecks] = useState(false);
  // D-168：中の項目ごと削除しようとしているグループ（SC-07 の見出しの左スワイプと同じく、確認してから消す）
  const [deletingGroup, setDeletingGroup] = useState<PasteGroup | null>(null);
  // D-189（利用者の指示）：見出しの「…」から削除を選んだか。確認の「キャンセル」でその「…」を開き直す
  const deletingFromMenu = useRef(false);
  // D-165：行を動かしている間か。その間の Esc は並べ替えだけをやめ、ダイアログは閉じない
  const dragging = useRef(false);
  // D-168：行の「…」のメニューを開いているか。メニュー（RowMenu）は Esc を受けると自分で閉じるので、
  // ダイアログに Esc が届くころには「何も開いていない」ように見える。押した時点で開いていたかを覚えておく
  const menuOpen = useRef(false);
  useEffect(() => {
    menuOpen.current = openKey !== null;
  }, [openKey]);
  // 行を動かしている間・メニューを開いている間の Esc（それぞれが取りやめるので、ダイアログは閉じない）
  const escapeHandledByRow = useRef(false);

  // D-167（利用者の指示）：ダイアログの大きさ（高さと位置）は、操作や中身にかかわらず変えない。
  // 開いたときに画面の高さから決め、一覧（PastePreviewList）が残りの高さを使う。中身が増えたり減ったりしても、
  // 動かしている行や押した行がずれて見えない（D-165 で上端だけ止めていたが、下の端が動いて見えた）
  // 貼り付けた後にだけ開く（サーバーでは描かない）ので、開いたときの画面の大きさで決める
  const [frame, setFrame] = useState<DialogFrame | null>(() =>
    typeof window === "undefined" ? null : dialogFrame(),
  );

  useLayoutEffect(() => {
    openModal(ref.current);
  }, []);

  // 画面の幅が変わった（向きを変えた）ときだけ決め直す。
  // 文字の欄でキーボードが出入りしても幅は変わらないので、決め直さない（大きさを変えないため）
  useEffect(() => {
    function remeasure() {
      setFrame((current) =>
        current && current.width === window.innerWidth
          ? current
          : dialogFrame(),
      );
    }
    window.addEventListener("resize", remeasure);
    return () => window.removeEventListener("resize", remeasure);
  }, []);

  // 並べ替え（dnd-kit）・メニュー（RowMenu）が Esc を受け取ってやめる前に覚えておく。ダイアログの cancel はその後に同じ処理の中で届く。
  // マウスで動かしている間はカーソルがダイアログの外（body）にあることがあるので、window で先に受ける
  useEffect(() => {
    function rememberEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (!dragging.current && !menuOpen.current) return;
      escapeHandledByRow.current = true;
      window.setTimeout(() => {
        escapeHandledByRow.current = false;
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
      ? `一度に追加できるのは${MAX_PASTED_ITEMS}件までです（今は${adding}件）。要らない行を削除してください。`
      : groupNames.length + newGroups > MAX_GROUPS
        ? `グループは${MAX_GROUPS}個までです。新しいグループを${groupNames.length + newGroups - MAX_GROUPS}つ減らしてください（「項目にする」か「削除」）。`
        : itemCount + adding > MAX_ITEMS_PER_LIST
          ? ITEM_LIMIT_MESSAGE
          : null;
  // D-247：今あるグループの見出しだけが残っても（中の行を全部外したとき）、足すものはない
  const empty = adding === 0 && newGroups === 0;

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
    <>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        aria-describedby={summaryId}
        onCancel={(event) => {
          event.preventDefault();
          // 行を動かしている間の Esc は並べ替えだけをやめ（動かす前に戻る）、メニューを開いている間の Esc はメニューだけを閉じる
          if (escapeHandledByRow.current) {
            escapeHandledByRow.current = false;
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
          if (!sending) onCancel(true);
        }}
        // D-164（利用者の指示）：プレビューで直した内容をなくさないよう、外枠を押しても閉じない（共通5の例外）。
        // 閉じるのは「キャンセル」・「×」（D-299）と Esc だけ
        style={
          frame
            ? {
                marginTop: frame.top,
                marginBottom: "auto",
                height: frame.height,
                maxHeight: "none",
              }
            : undefined
        }
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50"
      >
        <div className="flex h-full min-h-0 flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              まとめて追加
            </h2>
            <DialogCloseButton onClick={() => onCancel()} disabled={sending} />
          </div>
          <p id={summaryId} role="status">
            {empty ? (
              "追加する項目がありません。"
            ) : adding > 0 ? (
              <>
                {adding}件を追加します。
                {/* 内訳は次の行に小さく出す（狭い画面で途中で折り返したり、はみ出したりしないように）。
                  D-167：内訳がないときも行の高さを取り、グループを作ったときなどに下の一覧の位置を動かさない */}
                <span className="block min-h-5 text-sm text-muted">
                  {details.join("・")}
                </span>
              </>
            ) : (
              `新しいグループを${newGroups}つ作ります。`
            )}
          </p>
          {problem && <p className="text-sm text-danger">{problem}</p>}

          {/* D-163（利用者の指示）：チェック済みの印のある行があるときだけ出す。押すとすぐプレビューの四角と件数が変わる。
              スイッチだけにし、印の説明文は出さない（利用者の指示） */}
          {hasCheckedMarks && (
            <button
              type="button"
              role="switch"
              aria-checked={keepChecks}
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
          )}

          {/* 読み取った構成。SC-07 と同じく見出しは薄い緑の地、グループの中の項目は1段右（D-73）。未分類は下（D-165） */}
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
              onError={setError}
              onDeleteGroup={(group, fromMenu) => {
                deletingFromMenu.current = fromMenu;
                setDeletingGroup(group);
              }}
            />
          )}

          <button
            type="button"
            onClick={onPasteAsOne}
            disabled={sending}
            // 一覧がないとき（全部外した）も、下のボタンの位置を変えない
            className="mt-auto self-start btn-outline btn-sm tap-target"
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
              onClick={() => onCancel()}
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
      {/* D-168：SC-07 と同じ確認（D-105）。このダイアログの外に置く（中に置くと、確認の Esc が外側のダイアログの
        キャンセルとしても届き、まとめて追加ごと閉じてしまうため） */}
      <ConfirmDialog
        open={deletingGroup !== null}
        title="グループの削除"
        message={
          deletingGroup
            ? groupDeleteMessage(deletingGroup.name, deletingGroup.items.length)
            : ""
        }
        caution="※ 削除すると元に戻せません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        destructive
        onConfirm={() => {
          if (deletingGroup) {
            const { id } = deletingGroup;
            changeDraft((current) => dropGroup(current, id, "removeAll"));
          }
          setDeletingGroup(null);
        }}
        onCancel={() => {
          if (deletingGroup && deletingFromMenu.current)
            setOpenKey(groupKey(deletingGroup.id));
          setDeletingGroup(null);
        }}
      />
    </>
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
