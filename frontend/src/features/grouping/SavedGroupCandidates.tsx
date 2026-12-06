"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingRows } from "@/components/LoadingRows";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { RepeatBadge } from "@/features/lists/RepeatBadge";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { GroupCheckMode, SavedGroup } from "@/types/api";
import { forgetSavedCandidate } from "@/features/saved-items/savedCandidates";

// 読み込んだ候補。null は読み込み中
export type CandidatesState = { savedGroups: SavedGroup[] } | { error: string };

type Props = {
  candidates: CandidatesState | null;
  // 下書きにある丸の名前。同じ名前の候補は「追加済み」にして押せなくする
  takenNames: readonly string[];
  // グループが20件のときは押せない（D-57）
  full: boolean;
  // D-122：候補から足したグループは、覚えたチェックの動きで始まる
  onPick: (name: string, checkMode: GroupCheckMode) => void;
  onRemoved: (savedGroupId: number) => void;
  onRetry: () => void;
};

/**
 * SC-09-11・12：「グループを追加」の入力欄の下に出す、よく使うグループの候補（F-28、D-102）。
 * このリストのカテゴリーの候補だけを、新しく保存した順に出す。カテゴリーは切り替えない。
 * 押すと、名前を入力して確定したときと同じく丸を下書きに足す（画面を離れるまで保存しない、D-113）。
 * チェックの動きは、上の選ぶ欄ではなく、候補が覚えている設定を使う（D-122）。
 */
export function SavedGroupCandidates({
  candidates,
  takenNames,
  full,
  onPick,
  onRemoved,
  onRetry,
}: Props) {
  const redirectIfAuthError = useAuthErrorRedirect();
  const [deleteTarget, setDeleteTarget] = useState<SavedGroup | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // SC-09-12：確認してから完全に削除する（API-41）。下書きの丸・ほかのリストのグループは残る
  async function handleDelete() {
    if (!deleteTarget) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      await clientApi<void>(`/saved-groups/${deleteTarget.id}`, {
        method: "DELETE",
      });
      // D-176：「よく使う項目から追加」（SC-08）で覚えた候補からも外す
      forgetSavedCandidate("groups", deleteTarget.id);
      onRemoved(deleteTarget.id);
      setDeleteTarget(null);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // ほかの画面で先に削除されていたら、消えたものとして候補から外す
      if (failure instanceof ApiError && failure.status === 404) {
        forgetSavedCandidate("groups", deleteTarget.id);
        onRemoved(deleteTarget.id);
        setDeleteTarget(null);
        return;
      }
      setDeleteError(NETWORK_ERROR_MESSAGE);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      aria-label="よく使うグループ"
      className="flex min-h-0 flex-col gap-2"
    >
      <h3 className="text-sm font-bold">よく使うグループ</h3>
      {/* D-73（利用者の指示）：候補が届いても、名前の入力欄や追加ボタンの位置を変えない（高さは候補の数で変えない）。
          D-188：ダイアログが画面に入りきらないときだけ、この欄を縮めてボタンを画面の中に残す */}
      <div
        aria-busy={candidates === null}
        className="h-48 min-h-24 overflow-y-auto overscroll-contain"
      >
        {candidates === null ? (
          <LoadingRows />
        ) : "error" in candidates ? (
          // SC-09-1：候補を読めなくても、名前を入力して追加できる
          <div className="flex items-center gap-3">
            <p role="alert" className="text-sm text-danger">
              {candidates.error}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="shrink-0 btn-outline btn-sm"
            >
              もう一度読み込む
            </button>
          </div>
        ) : candidates.savedGroups.length === 0 ? (
          <p className="text-sm text-muted">
            保存したグループはありません。丸の「…」から保存できます。
          </p>
        ) : (
          <ul className="flex flex-col">
            {candidates.savedGroups.map((savedGroup) => {
              const taken = takenNames.includes(savedGroup.name);
              return (
                <li
                  key={savedGroup.id}
                  className="flex items-center gap-3 border-b border-line-soft"
                >
                  {/* 指で押しやすいよう、候補と「削除」は高さ44px以上にする（利用者の指示） */}
                  <button
                    type="button"
                    onClick={() =>
                      onPick(savedGroup.name, savedGroup.check_mode)
                    }
                    disabled={taken || full}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded px-2 py-1 text-left press disabled:opacity-50"
                  >
                    {/* D-122：繰り返し利用で覚えた候補は、名前の下に印を付ける（名前の幅を狭めない）。通常の候補には出さない */}
                    <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                      <span className="max-w-full wrap-break-word">
                        {savedGroup.name}
                      </span>
                      {savedGroup.check_mode === "repeat" && <RepeatBadge />}
                    </span>
                    {/* 色だけでなく文字でも、追加できない理由を示す */}
                    {taken && (
                      <span className="shrink-0 text-xs text-muted">
                        追加済み
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`${savedGroup.name}を候補から削除`}
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(savedGroup);
                    }}
                    className="min-h-11 shrink-0 rounded px-3 text-sm text-danger underline underline-offset-4 press"
                  >
                    削除
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        message="この候補を削除しますか？"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={deleting}
        destructive
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
}
