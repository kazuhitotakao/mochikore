"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { focusNextAfterRemoval } from "@/components/menuFocus";
import { openModal } from "@/components/openModal";
import { RowMenu } from "@/components/RowMenu";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { ItemCheck, PackingListItem } from "@/types/api";
import {
  NEWER_CHECK_MESSAGE,
  checkHistoryAction,
  checkHistoryConfirm,
  keptNewerCheck,
  type CheckHistoryAction,
} from "./checkHistoryAction";
import { waitForItemSaves } from "./itemSaveQueue";
import { checkHistoryDateLabel } from "./lastChecked";
import { PreviewError, PreviewLoading } from "./ListPreviewDialog";
import { MemberInitial } from "./MemberInitial";
import { purchaseIntervalLabel } from "./restock";

// 読み終わるまでダイアログを見せずに待つ長さ。本番の読み込み（約0.2〜0.3秒）が収まり、待たせすぎない長さ
const HIDDEN_WAIT_MS = 500;

const ITEM_GONE_MESSAGE = "この項目は見つかりません。";
// D-283：ほかの端末・メンバーが先に消していた。読み直した一覧を出して知らせる
const CHECK_GONE_MESSAGE = "この履歴は、すでに削除されています。";

type Props = {
  listId: number;
  itemId: number;
  // 行に出している名前（保存中・失敗した編集を含む、D-150）
  itemName: string;
  // D-278：普段の購入間隔（日数）。くり返し使うリスト（D-286）で計算できた項目だけ。なければ何も出さない
  intervalDays?: number | null;
  // D-283：項目が今チェック済みか。いちばん新しい履歴の操作を「チェックを取り消す」にするかを決める
  isChecked: boolean;
  // D-283：履歴を消した後の項目（チェック・前回の日時・普段の購入間隔）。親が一覧へ反映する
  onChanged: (item: PackingListItem) => void;
  // D-283：消そうとした履歴・チェックの状態が、ほかの端末・メンバーの操作で変わっていた。親がリストを読み直す
  onOutOfDate: () => void;
  onClose: () => void;
};

// 確かめている操作。消す履歴は番号で決める（日時・順番では決めない）
type Target = { check: ItemCheck & { id: number }; action: CheckHistoryAction };

/**
 * SC-07-28・D-249（利用者が案から選んだ）・D-264：項目のチェックの履歴。新しい順に10件まで、日付と曜日だけを出す。
 * 共同編集のリストでは、チェックした人の表示名も出す（D-130）。くり返し使うリスト（D-286）では、普段の間隔も出す（D-278）。
 * D-283（利用者の指示）：行の右端の「…」から、1件ずつ直せる。いちばん新しい履歴で項目がチェック済みなら
 * 「チェックを取り消す」（履歴を消してチェックも外す）、それ以外は「履歴を削除」（チェックは変えない）。
 * 消せない履歴（共同編集のほかのメンバーのチェック）には「…」を出さない。
 * Esc・外枠・「閉じる」で閉じる（02_画面配置 共通5）。開いたときだけ置き、閉じたら親が外す
 */
export function CheckHistoryDialog({
  listId,
  itemId,
  itemName,
  intervalDays = null,
  isChecked,
  onChanged,
  onOutOfDate,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const redirectIfAuthError = useAuthErrorRedirect();
  const [checks, setChecks] = useState<ItemCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waitedLong, setWaitedLong] = useState(false);
  const [menuId, setMenuId] = useState<number | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // 読み直した後に、一覧の上に出す知らせ（先に消されていた・状態が変わっていた・後からのチェックが残った）
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(true);
  const list = useRef<HTMLOListElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // D-189：履歴を消した後にカーソルを移す行（消した行の所へ来た行の順番）。消したときだけ入れる
  const focusAfterDelete = useRef<number | null>(null);
  // メニュー（RowMenu）は Esc・外を押したときに自分で先に閉じるので、ダイアログに届くころには「何も開いていない」ように見える。
  // 押した時点で開いていたかを覚えておき、その Esc・外枠ではメニューを閉じるだけにする（SC-08 と同じ、D-168）
  const menuOpen = useRef(false);
  const closingMenu = useRef(false);
  useEffect(() => {
    menuOpen.current = menuId !== null;
  }, [menuId]);
  useEffect(() => {
    function rememberEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      closingMenu.current = menuOpen.current;
      // Chrome は、ダイアログが Esc で閉じるのを止められる回数を限っている。メニューを開いて Esc で閉じるのを3回くり返すと、
      // 止められずに履歴ごと閉じた。メニューを閉じるだけの Esc はキーの時点で止め、ダイアログを閉じる要求にしない
      // （メニューは RowMenu が自分で閉じる）。キーを止めても閉じる要求が来るブラウザでは、上の closingMenu で止める
      if (menuOpen.current) event.preventDefault();
    }
    window.addEventListener("keydown", rememberEscape, true);
    return () => window.removeEventListener("keydown", rememberEscape, true);
  }, []);

  // Esc・外枠を押したときは「閉じる」と同じ。行のメニューを閉じるとき・確認を開いているとき・送信中は閉じない
  function closeIfIdle() {
    if (closingMenu.current) {
      closingMenu.current = false;
      return;
    }
    if (!target && !deleting) onClose();
  }
  const backdrop = useBackdropDismiss(closeIfIdle);

  useEffect(() => {
    openModal(ref.current);
    const timer = setTimeout(() => setWaitedLong(true), HIDDEN_WAIT_MS);
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer);
    };
  }, []);

  // D-146：チェックの保存は押した順に裏で送るので、付けたばかりのチェックを送り終えてから読む（API-91）
  const fetchChecks = useCallback(async () => {
    await waitForItemSaves(listId);
    return clientApi<ItemCheck[]>(`/items/${itemId}/check-history`);
  }, [listId, itemId]);

  const showLoadFailure = useCallback(
    (failure: unknown) => {
      if (!mounted.current || redirectIfAuthError(failure)) return;
      // ほかの画面で削除された項目・メンバーから外されたリスト（D-43）
      setError(
        failure instanceof ApiError && failure.status === 404
          ? ITEM_GONE_MESSAGE
          : NETWORK_ERROR_MESSAGE,
      );
    },
    [redirectIfAuthError],
  );

  useEffect(() => {
    let current = true;
    fetchChecks()
      .then((result) => {
        if (current) setChecks(result);
      })
      .catch((failure: unknown) => {
        if (current) showLoadFailure(failure);
      });
    return () => {
      current = false;
    };
  }, [fetchChecks, showLoadFailure]);

  // D-189：押した「…」は行ごと消えるので、キーボードで消したときだけ、次の行（なければ前の行）の「…」へカーソルを移す。
  // 消せる行が残っていなければ「閉じる」へ。指・マウスでは移さない（focusNextAfterRemoval）。
  // 確認（ConfirmDialog）は自分の effect で閉じてカーソルを戻そうとするので、その後（親の effect）で移す
  useEffect(() => {
    const index = focusAfterDelete.current;
    if (index === null) return;
    focusAfterDelete.current = null;
    const rows = [...(list.current?.children ?? [])];
    const next = [...rows.slice(index), ...rows.slice(0, index).reverse()]
      .map((row) => row.querySelector<HTMLElement>("[data-menu-trigger]"))
      .find((button) => button !== null);
    focusNextAfterRemoval(next ?? closeButton.current);
  }, [checks]);

  // D-283：保存できてから一覧を変える（通信に失敗したのに、画面だけ消えたままにしない）
  async function handleDelete() {
    if (!target || deleting) return;
    const { check, action } = target;
    setDeleting(true);
    setDeleteError(null);
    try {
      await waitForItemSaves(listId);
      const saved = await clientApi<PackingListItem>(
        `/items/${itemId}/check-history/${check.id}`,
        // チェックも外すのは、「チェックを取り消す」と確かめたときだけ
        { method: "DELETE", body: { uncheck: action === "cancel" } },
      );
      if (!mounted.current) return;
      focusAfterDelete.current =
        checks?.findIndex((row) => row.id === check.id) ?? null;
      setChecks(
        (current) => current?.filter((row) => row.id !== check.id) ?? null,
      );
      // 古い画面から取り消したとき：後からのチェックが残る。知らせて、そのチェックが見えるよう履歴を読み直す
      const kept = keptNewerCheck(action, saved.is_checked);
      setNotice(kept ? NEWER_CHECK_MESSAGE : null);
      setTarget(null);
      onChanged(saved);
      if (kept) {
        try {
          const latest = await fetchChecks();
          if (mounted.current) setChecks(latest);
        } catch (reloadFailure) {
          showLoadFailure(reloadFailure);
        }
      }
    } catch (failure) {
      if (!mounted.current || redirectIfAuthError(failure)) return;
      const status = failure instanceof ApiError ? failure.status : null;
      if (status === 404 || status === 422) {
        // 先に消されていた（404）・チェックの状態やメンバーが変わっていた（422）。
        // 確認を閉じ、履歴とリストを読み直して、今の状態から選び直してもらう
        setTarget(null);
        setNotice(
          status === 404
            ? CHECK_GONE_MESSAGE
            : failure instanceof ApiError
              ? failure.message
              : NETWORK_ERROR_MESSAGE,
        );
        onOutOfDate();
        try {
          const latest = await fetchChecks();
          if (mounted.current) setChecks(latest);
        } catch (reloadFailure) {
          showLoadFailure(reloadFailure);
        }
      } else {
        setDeleteError(
          failure instanceof ApiError ? failure.message : NETWORK_ERROR_MESSAGE,
        );
      }
    } finally {
      if (mounted.current) setDeleting(false);
    }
  }

  // D-249：待ちの線の高さで開いてから履歴の件数の高さへ変わると、中央にそろえた枠の上下が動いてカクつく。
  // 開くのは押したときのまま（後ろは押せない・Esc で閉じる）にして、届くまでは見せない。
  // 0.5秒を超えて待つときだけ、待ちの線の形で先に見せる
  const visible = waitedLong || checks !== null || error !== null;
  // 「…」のない行も、名前の右端を「…」のある行とそろえる
  const anyMenu =
    checks?.some((check) => check.id !== null && check.can_delete) ?? false;
  const confirm = target
    ? checkHistoryConfirm(
        target.action,
        checkHistoryDateLabel(target.check.checked_at),
      )
    : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        closeIfIdle();
      }}
      // ブラウザが止めさせずに閉じたとき（Esc で閉じるのを続けて止めた後など）も、親に閉じたと伝える。
      // 伝えないと親は開いたつもりのままで、同じ項目の履歴をもう開けない。中の確認が閉じたときは対象外
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      {...backdrop}
      // 行のメニューを開いたまま外枠を押したときは、メニューを閉じるだけにする（Esc は rememberEscape）
      onPointerDownCapture={() => {
        closingMenu.current = menuOpen.current;
      }}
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

        {notice && !error && (
          <p role="status" className="text-sm text-danger">
            {notice}
          </p>
        )}

        {error ? (
          <PreviewError message={error} />
        ) : checks === null ? (
          <PreviewLoading />
        ) : checks.length === 0 ? (
          <p className="pt-2 text-muted">まだチェックしていません。</p>
        ) : (
          <ol ref={list} className="flex flex-col">
            {checks.map((check, index) => {
              const { id } = check;
              const dateLabel = checkHistoryDateLabel(check.checked_at);
              const action =
                id !== null && check.can_delete
                  ? checkHistoryAction(index, isChecked)
                  : null;
              return (
                <li
                  key={id ?? `${check.checked_at}-${index}`}
                  className="flex min-h-11 items-center gap-3 border-b border-line-soft last:border-b-0"
                >
                  <span className="shrink-0 tabular-nums">{dateLabel}</span>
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
                      {/* 幅360px未満で「…」の列があると、名前が1文字しか入らない。丸（頭文字と色）だけにする */}
                      <span
                        className={`truncate ${anyMenu ? "max-[359px]:sr-only" : ""}`}
                      >
                        {check.checked_by.display_name}
                      </span>
                    </span>
                  )}
                  {id !== null && action ? (
                    <RowMenu
                      label={`${dateLabel}の操作`}
                      open={menuId === id}
                      onOpenChange={(open) => setMenuId(open ? id : null)}
                      // 余白に重ねて、「…」の右端を見出しの右端にそろえる
                      className={`-mr-2 shrink-0 ${check.checked_by ? "" : "ml-auto"}`}
                      items={[
                        {
                          key: action,
                          label:
                            action === "cancel"
                              ? "チェックを取り消す"
                              : "履歴を削除",
                          icon: action === "cancel" ? "undo" : "trash",
                          danger: true,
                          onSelect: () => {
                            setMenuId(null);
                            setDeleteError(null);
                            setTarget({ check: { ...check, id }, action });
                          },
                        },
                      ]}
                    />
                  ) : (
                    anyMenu && (
                      <span
                        aria-hidden="true"
                        className="-mr-2 w-11 shrink-0"
                      />
                    )
                  )}
                </li>
              );
            })}
          </ol>
        )}

        <div className="mt-2 flex justify-end">
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            className="btn-outline"
          >
            閉じる
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        caution={confirm?.caution}
        confirmLabel={confirm?.confirmLabel ?? ""}
        cancelLabel="キャンセル"
        busy={deleting}
        destructive
        error={deleteError}
        onConfirm={() => void handleDelete()}
        // D-189（利用者の指示）：「キャンセル」（Esc・外枠も同じ）では、その行の「…」を開き直す
        onCancel={() => {
          if (target) setMenuId(target.check.id);
          setTarget(null);
          setDeleteError(null);
        }}
      />
    </dialog>
  );
}
