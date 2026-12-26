"use client";

import { useEffect, useId, useRef, useState } from "react";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { ItemCheck } from "@/types/api";
import { waitForItemSaves } from "./itemSaveQueue";
import { checkHistoryDateLabel } from "./lastChecked";
import { PreviewError, PreviewLoading } from "./ListPreviewDialog";
import { MemberInitial } from "./MemberInitial";
import { purchaseIntervalLabel } from "./restock";

// 読み終わるまでダイアログを見せずに待つ長さ。本番の読み込み（約0.2〜0.3秒）が収まり、待たせすぎない長さ
const HIDDEN_WAIT_MS = 500;

type Props = {
  listId: number;
  itemId: number;
  // 行に出している名前（保存中・失敗した編集を含む、D-150）
  itemName: string;
  // D-278：普段の購入間隔（日数）。買い物のリストで計算できた項目だけ。なければ何も出さない
  intervalDays?: number | null;
  onClose: () => void;
};

/**
 * SC-07-28・D-249（利用者が案から選んだ）・D-264：項目のチェックの履歴。新しい順に10件まで、日付と曜日だけを出す。
 * 共同編集のリストでは、チェックした人の表示名も出す（D-130）。買い物のリストでは、普段の購入間隔も出す（D-278）。
 * 見るだけで、ここからは直さない。
 * Esc・外枠・「閉じる」で閉じる（02_画面配置 共通5）。開いたときだけ置き、閉じたら親が外す
 */
export function CheckHistoryDialog({
  listId,
  itemId,
  itemName,
  intervalDays = null,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const redirectIfAuthError = useAuthErrorRedirect();
  const [checks, setChecks] = useState<ItemCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waitedLong, setWaitedLong] = useState(false);
  const backdrop = useBackdropDismiss(onClose);

  useEffect(() => {
    openModal(ref.current);
    const timer = setTimeout(() => setWaitedLong(true), HIDDEN_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let current = true;
    // D-146：チェックの保存は押した順に裏で送るので、付けたばかりのチェックを送り終えてから読む（API-91）
    waitForItemSaves(listId)
      .then(() => clientApi<ItemCheck[]>(`/items/${itemId}/check-history`))
      .then((result) => {
        if (current) setChecks(result);
      })
      .catch((failure: unknown) => {
        if (!current || redirectIfAuthError(failure)) return;
        // ほかの画面で削除された項目・メンバーから外されたリスト（D-43）
        setError(
          failure instanceof ApiError && failure.status === 404
            ? "この項目は見つかりません。"
            : NETWORK_ERROR_MESSAGE,
        );
      });
    return () => {
      current = false;
    };
  }, [listId, itemId, redirectIfAuthError]);

  // D-249：待ちの線の高さで開いてから履歴の件数の高さへ変わると、中央にそろえた枠の上下が動いてカクつく。
  // 開くのは押したときのまま（後ろは押せない・Esc で閉じる）にして、届くまでは見せない。
  // 0.5秒を超えて待つときだけ、待ちの線の形で先に見せる
  const visible = waitedLong || checks !== null || error !== null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
      // D-188：画面に収め、「閉じる」をいつも見せる
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground open:flex open:flex-col ${visible ? "backdrop:bg-overlay/50" : "opacity-0 backdrop:bg-transparent"}`}
    >
      <div className="flex min-h-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="text-lg font-bold">
            チェックの履歴
          </h2>
          <p className="text-sm text-muted wrap-break-word">{itemName}</p>
          {intervalDays !== null && (
            <p className="text-sm text-muted">
              普段は{purchaseIntervalLabel(intervalDays)}
            </p>
          )}
        </div>

        {error ? (
          <PreviewError message={error} />
        ) : checks === null ? (
          <PreviewLoading />
        ) : checks.length === 0 ? (
          <p className="pt-2 text-muted">まだチェックしていません。</p>
        ) : (
          <ol className="flex flex-col">
            {checks.map((check, index) => (
              <li
                key={`${check.checked_at}-${index}`}
                className="flex min-h-11 items-center gap-3 border-b border-line-soft last:border-b-0"
              >
                <span className="shrink-0 tabular-nums">
                  {checkHistoryDateLabel(check.checked_at)}
                </span>
                {check.checked_by && (
                  <span
                    title={check.checked_by.display_name}
                    className="ml-auto flex min-w-0 items-center gap-1.5 text-sm text-muted"
                  >
                    {/* D-266：項目の行と同じ頭文字の丸と色で、誰のチェックかを見分ける */}
                    <MemberInitial
                      member={check.checked_by}
                      className="size-5 text-xs"
                    />
                    <span className="sr-only">チェックした人：</span>
                    <span className="truncate">
                      {check.checked_by.display_name}
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}

        <div className="mt-2 flex justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            閉じる
          </button>
        </div>
      </div>
    </dialog>
  );
}
