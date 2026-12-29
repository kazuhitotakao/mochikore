"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { FieldError } from "@/components/FieldError";
import { openModal } from "@/components/openModal";
import { LimitedInput } from "@/components/LimitedInput";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { trimLikeLaravel } from "@/features/auth/validation";
import { GROUP_NAME_MAX_LENGTH, validateGroupName } from "./validation";

type Props = {
  title: string;
  submitLabel: string;
  initialName: string;
  // 同じリストのほかのグループの名前。同名を確かめる（D-57）
  otherNames: readonly string[];
  onSubmit: (name: string) => void;
  // 「キャンセル」・Esc・外枠を押したとき（外枠は利用者の指示）
  onCancel: () => void;
  // D-185：項目を「＋ グループを追加」へ動かして開いたときに、見出しの下で何を入れるかを伝える
  description?: string;
  // SC-09-11：「グループを追加」のときだけ、入力欄の下によく使うグループの候補を出す（D-102）
  children?: ReactNode;
};

// SC-09-3・5：グループ名の入力。下書きに入れるだけで、まだ保存しない（画面を離れるときにまとめて保存する、D-59・D-113）。
// 開くたびに作り直すので、親は開いている間だけ表示する
export function GroupNameDialog({
  title,
  submitLabel,
  initialName,
  otherNames,
  onSubmit,
  onCancel,
  description,
  children,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const backdrop = useBackdropDismiss(onCancel);

  useEffect(() => {
    openModal(ref.current);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = validateGroupName(name, otherNames);
    if (invalid) {
      setError(invalid);
      return;
    }
    // 表示と比べやすいよう、Laravel と同じく前後の空白を削った名前を下書きに入れる
    onSubmit(trimLikeLaravel(name));
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      {...backdrop}
      // D-188（利用者の指示）：画面に収め、ボタンをいつも見せる。低い画面では、よく使うグループの候補の欄だけを縮める
      // （それでも入りきらない画面では、ダイアログの中を動かす）
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50 open:flex open:flex-col"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex min-h-0 flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            <DialogCloseButton onClick={onCancel} />
          </div>
          {description && (
            <p
              id={descriptionId}
              className="text-sm wrap-break-word text-muted"
            >
              {description}
            </p>
          )}
        </div>
        {/* D-143：開いたときは入力欄でなくダイアログ自体にカーソルを置く */}
        <div>
          <label htmlFor={inputId} className="mb-1 block font-bold">
            グループ名
          </label>
          <LimitedInput
            maxChars={GROUP_NAME_MAX_LENGTH}
            id={inputId}
            type="text"
            value={name}
            aria-invalid={Boolean(error)}
            aria-describedby={errorId}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className="field w-full"
          />
          <FieldError id={errorId} message={error ?? undefined} />
        </div>
        {children}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="btn-outline">
            キャンセル
          </button>
          <button type="submit" className="btn-primary">
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
