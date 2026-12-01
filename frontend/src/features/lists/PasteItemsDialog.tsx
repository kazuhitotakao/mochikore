"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { LimitedInput } from "@/components/LimitedInput";
import { SwitchIndicator } from "@/components/SwitchIndicator";
import { openModal } from "@/components/openModal";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PasteItemsResult } from "@/types/api";
import { ITEM_LIMIT_MESSAGE, itemAdditionLimitMessage } from "./itemErrors";
import {
  MAX_PASTED_ITEMS,
  UNGROUPED_NAME,
  countItemsUnder,
  dropHeading,
  parsePastedText,
  rowGroups,
  toPastePayload,
  type PasteRow,
} from "./pasteText";
import { trimLikeLaravel } from "@/features/auth/validation";
import { ITEM_NAME_MAX_LENGTH } from "./validation";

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
 * 読み取ったグループと項目を SC-07 と同じ見た目で並べ、行ごとに「グループにする／項目にする」「名前を変える」「外す」で直してから、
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
  const [rows, setRows] = useState<PasteRow[]>(() => parsePastedText(text));
  // 操作を出している行（「…」を押した行）と、名前を変えている行
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // D-163（利用者の指示）：行の頭のチェック済みの印（☑ など）をチェック状態として引き継ぐか。初めはオフ（全部チェックなし）
  const [keepChecks, setKeepChecks] = useState(false);

  useEffect(() => {
    openModal(ref.current);
  }, []);

  // チェック済みの印のある項目があるときだけ、引き継ぐかを選べる。外して印がなくなったら、引き継がないのと同じ
  const hasCheckedMarks = rows.some(
    (row) => row.kind === "item" && row.checked,
  );
  const keep = hasCheckedMarks && keepChecks;
  const payload = toPastePayload(rows, keep);
  const groupsOfRows = rowGroups(rows);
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

  function update(key: string, change: Partial<PasteRow> | null) {
    setError(null);
    setRows((current) =>
      change === null
        ? current.filter((row) => row.key !== key)
        : current.map((row) => (row.key === key ? { ...row, ...change } : row)),
    );
  }

  // 行の操作を押したら、操作の並びを閉じてから変える
  function act(change: () => void) {
    setOpenKey(null);
    setError(null);
    change();
  }

  function commitRename(key: string, value: string) {
    const name = trimLikeLaravel(value);
    setEditingKey(null);
    // 空にして確定したら、その行を外す
    update(key, name === "" ? null : { name, truncated: false });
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

        {/* 読み取った構成。SC-07 と同じく見出しは薄い緑の地、グループの中の項目は1段右（D-73） */}
        {rows.length > 0 && (
          <ul className="flex max-h-[45dvh] flex-col overflow-y-auto overscroll-contain rounded-xl border border-line p-1">
            {rows.map((row, index) => {
              const isGroup = row.kind === "group";
              // 上の見出しのグループ（位置で決まる）。「グループから外す」をした項目は、見出しの下でもグループに入れない（D-164。文言は利用者の指示）
              const aboveGroup = isGroup ? null : groupsOfRows[index];
              const inGroup = aboveGroup !== null && !row.outside;
              const movedOut = aboveGroup !== null && row.outside === true;
              const menuOpen = openKey === row.key;
              const under = isGroup ? countItemsUnder(rows, row.key) : 0;
              return (
                <li
                  key={row.key}
                  className={`flex flex-col ${isGroup ? "mt-1 first:mt-0" : ""}`}
                >
                  <div
                    className={`flex min-h-11 items-center gap-2 ${
                      isGroup
                        ? "rounded-lg bg-brand-soft pl-3"
                        : `${inGroup ? "pl-7" : "pl-3"} border-b border-line-soft`
                    }`}
                  >
                    {/* D-163：チェック済みの印のある行があるときだけ、項目の行に四角を出す。引き継ぐときだけ印の行にチェックを付ける */}
                    {!isGroup && hasCheckedMarks && (
                      <span
                        aria-hidden="true"
                        className={`check-square ${keep && row.checked ? "check-square-on" : ""}`}
                      />
                    )}
                    {editingKey === row.key ? (
                      <LimitedInput
                        aria-label={isGroup ? "グループ名" : "項目名"}
                        defaultValue={row.name}
                        maxChars={ITEM_NAME_MAX_LENGTH}
                        // 「名前を変える」を押した操作の続きなので、欄にカーソルを置く
                        ref={(node) => node?.focus()}
                        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                          if (event.nativeEvent.isComposing) return;
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRename(row.key, event.currentTarget.value);
                          }
                        }}
                        onBlur={(event) =>
                          commitRename(row.key, event.currentTarget.value)
                        }
                        className="field my-1 min-w-0 flex-1"
                      />
                    ) : (
                      <span className="flex min-w-0 flex-1 flex-col py-2">
                        <span
                          className={`wrap-break-word ${isGroup ? "font-bold" : ""}`}
                        >
                          {row.name}
                          {!isGroup && keep && row.checked && (
                            <span className="sr-only">（チェック済み）</span>
                          )}
                        </span>
                        {isGroup && (
                          <span className="text-xs text-muted">
                            {row.name === UNGROUPED_NAME
                              ? "グループなし"
                              : groupNames.includes(row.name)
                                ? "今あるグループに追加"
                                : "新しいグループ"}
                          </span>
                        )}
                        {movedOut && (
                          <span className="text-xs text-muted">
                            グループなし
                          </span>
                        )}
                        {row.truncated && (
                          <span className="text-xs text-muted">
                            {ITEM_NAME_MAX_LENGTH}文字までにしました
                          </span>
                        )}
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`${row.name}の操作`}
                      aria-expanded={menuOpen}
                      disabled={sending}
                      onClick={() => setOpenKey(menuOpen ? null : row.key)}
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted press hover:bg-sunken"
                    >
                      …
                    </button>
                  </div>
                  {/* 一覧の中で動かすので、重ねるメニューではなく行のすぐ下に出す（ダイアログの端で切れないように） */}
                  {/* D-164（利用者の指示）：見出しの行は、やめても中の項目を一つ上のグループに入れず、グループの外へ出す。
                      見出しの下の項目は、位置を変えずにグループの外へ出せ、戻せる */}
                  {menuOpen && (
                    <div className="flex flex-wrap gap-2 py-2 pl-3">
                      {aboveGroup !== null && (
                        // どのグループのことか分かるよう、上の見出しの名前を出す（見出しだけ外した後は、もっと上のグループになる）
                        <MenuChip
                          disabled={sending}
                          onClick={() =>
                            act(() =>
                              update(row.key, { outside: !row.outside }),
                            )
                          }
                        >
                          {row.outside
                            ? `「${shortName(aboveGroup)}」に戻す`
                            : `「${shortName(aboveGroup)}」から外す`}
                        </MenuChip>
                      )}
                      <MenuChip
                        disabled={sending}
                        onClick={() =>
                          act(() =>
                            isGroup
                              ? setRows((current) =>
                                  dropHeading(current, row.key, "item"),
                                )
                              : update(row.key, {
                                  kind: "group",
                                  checked: false,
                                  outside: false,
                                }),
                          )
                        }
                      >
                        {isGroup ? "項目にする" : "グループにする"}
                      </MenuChip>
                      <MenuChip
                        disabled={sending}
                        onClick={() => act(() => setEditingKey(row.key))}
                      >
                        名前を変える
                      </MenuChip>
                      {isGroup && under > 0 ? (
                        <>
                          <MenuChip
                            disabled={sending}
                            onClick={() =>
                              act(() =>
                                setRows((current) =>
                                  dropHeading(current, row.key, "remove"),
                                ),
                              )
                            }
                          >
                            見出しだけ外す
                          </MenuChip>
                          <MenuChip
                            disabled={sending}
                            danger
                            onClick={() =>
                              act(() =>
                                setRows((current) =>
                                  dropHeading(current, row.key, "removeAll"),
                                ),
                              )
                            }
                          >
                            項目ごと外す（{under}件）
                          </MenuChip>
                        </>
                      ) : (
                        <MenuChip
                          disabled={sending}
                          danger
                          onClick={() => act(() => update(row.key, null))}
                        >
                          外す
                        </MenuChip>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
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

// 操作のボタンに出すグループ名。長い名前はボタンが2行にならないよう12文字で省く
function shortName(name: string): string {
  const chars = Array.from(name);
  return chars.length > 12 ? `${chars.slice(0, 12).join("")}…` : name;
}

// 行の「…」で出す操作のボタン。押せる範囲は44px（tap-target）。外す操作は赤い文字。保存している間は押せない
function MenuChip({
  danger = false,
  disabled = false,
  onClick,
  children,
}: {
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`tap-target rounded-full border border-line px-3 py-1 text-sm press disabled:opacity-50 ${danger ? "text-danger" : ""}`}
    >
      {children}
    </button>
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
