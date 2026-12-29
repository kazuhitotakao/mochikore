"use client";

import {
  Children,
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import { DialogCloseButton } from "./DialogCloseButton";
import { useBackdropDismiss } from "./useBackdropDismiss";
import { openModal } from "./openModal";

type Props = {
  open: boolean;
  title: string;
  message: ReactNode;
  caution?: string;
  children?: ReactNode;
  confirmLabel: string;
  confirmButtonRef?: Ref<HTMLButtonElement>;
  cancelLabel: string;
  // 送信中は、どちらのボタンも押せないようにする
  busy?: boolean;
  // 削除など元に戻せない操作のときは、実行のボタンを赤にする
  destructive?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

// 02_画面配置 共通5：確認文と2つのボタン。
// ブラウザの dialog を使い、開いている間は後ろの画面を操作できないようにする。
// Esc・外枠を押したときは「キャンセル」と同じ（外枠は利用者の指示）。送信中は閉じない。
// D-301（利用者の指示）：見出しの右の「×」でも、「キャンセル」と同じく閉じる（ほかのダイアログとそろえる、D-299）
export function ConfirmDialog({
  open,
  title,
  message,
  caution,
  children,
  confirmLabel,
  confirmButtonRef,
  cancelLabel,
  busy = false,
  destructive = false,
  error,
  onConfirm,
  onCancel,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();

  function cancelIfIdle() {
    if (!busy) onCancel();
  }
  const backdrop = useBackdropDismiss(cancelIfIdle);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // 共通5（利用者の指示）：ブラウザは最初のボタン（「キャンセル」）にカーソルを置き、iPhone の Safari では
    // 指で開いてもカーソルの丸い線が出る。ボタンではなくダイアログ自体にカーソルを置き、線を出さない。
    // Enter を押しただけでは実行されず、Tab で「×」「キャンセル」の順に移れる（D-143 で全部のダイアログを同じにした）
    if (open) openModal(dialog);
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      // ダイアログ自体にカーソルを置けるようにする（Tab では止まらない）。枠の線は出さない
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={(event) => {
        event.preventDefault();
        cancelIfIdle();
      }}
      {...backdrop}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-background p-6 text-foreground outline-none backdrop:bg-overlay/50"
    >
      {/* D-301：すき間はほかのダイアログ（gap-3）より詰める。幅360pxで、いちばん長い見出し（13文字。
          「公開リストを削除しますか？」など）を今までどおり1行に収めるため。「×」の印は44pxの枠の中央なので、詰めても見出しとは離れて見える */}
      <div className="mb-3 flex items-start justify-between gap-1">
        <h2 id={titleId} className="min-w-0 text-lg font-bold">
          {title}
        </h2>
        <DialogCloseButton onClick={onCancel} disabled={busy} />
      </div>
      <div id={messageId}>
        <div className="space-y-1">
          {Children.map(message, (paragraph) => (
            <p>{paragraph}</p>
          ))}
        </div>
        {caution && <p className="mt-3 text-sm text-muted">{caution}</p>}
      </div>
      {children}
      {error && (
        <p role="alert" className="mt-3 text-danger">
          {error}
        </p>
      )}
      {/* 長い実行ボタンもスマホ幅で横に並ぶよう、文字の大きさと高さを保って横の余白を詰める。 */}
      <div className="mt-6 flex flex-wrap justify-end gap-3 max-[360px]:[&>button]:px-2.5 min-[360px]:flex-nowrap min-[360px]:[&>button]:min-w-0 min-[360px]:[&>button]:whitespace-nowrap">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="btn-outline"
        >
          {cancelLabel}
        </button>
        <button
          ref={confirmButtonRef}
          type="button"
          onClick={onConfirm}
          disabled={busy}
          // 「キャンセル」（btn-outline）と角の丸さ・高さをそろえる（D-73）
          className={destructive ? "btn-danger" : "btn-primary"}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
