"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { Icon, type IconName } from "@/components/Icon";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { photoErrorMessage } from "@/lib/photoFile";
import { loadReadingPhoto, type PhotoCrop } from "./readingPhoto";

type Props = {
  // 「写真から作成」（SC-06 から）・「写真から追加」（SC-08 から）
  title: string;
  onClose: () => void;
  onChosen: (crop: PhotoCrop) => void;
};

type Source = "camera" | "library";

/**
 * SC-22-1 写真の選択（F-53、D-306）。スマホは画面の下から、パソコンは中央に出す。
 * 使えない写真は、ここに理由を出す（V-50）。写真は画面の中でだけ持ち、まだ送らない
 */
export function PhotoSourceDialog({ title, onClose, onChosen }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [loading, setLoading] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const backdrop = useBackdropDismiss(onClose);
  // 読み込んでいる間に閉じたら、後から読めた写真で次の画面を開かない
  const closed = useRef(false);

  useEffect(() => {
    openModal(ref.current);
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  async function handleFile(
    event: ChangeEvent<HTMLInputElement>,
    source: Source,
  ) {
    const file = event.target.files?.[0];
    // 同じ写真を選び直しても、もう一度読み込めるようにする
    event.target.value = "";
    if (!file) return;
    setError(null);
    setLoading(source);
    try {
      const crop = await loadReadingPhoto(file);
      if (!closed.current) onChosen(crop);
    } catch (failure) {
      if (closed.current) return;
      setError(photoErrorMessage(failure));
      setLoading(null);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
      className="mx-auto mt-auto mb-0 max-h-[calc(100dvh-2rem)] w-full max-w-[640px] overflow-y-auto overscroll-contain rounded-t-3xl bg-background px-5 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-foreground backdrop:bg-overlay/50 sm:my-auto sm:max-w-sm sm:rounded-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-lg font-bold">
          {title}
        </h2>
        <DialogCloseButton onClick={onClose} />
      </div>
      <p className="mt-1 text-sm text-muted">
        お便りやメモの項目を読み取ります。
      </p>

      {/* 「撮影する」は、カメラを直接開ける端末（指で操作する端末）にだけ出す */}
      <div className="mt-4 grid gap-3 pointer-coarse:grid-cols-2">
        <SourceButton
          icon="camera"
          label="撮影する"
          loading={loading === "camera"}
          disabled={loading !== null}
          onClick={() => cameraRef.current?.click()}
          className="hidden pointer-coarse:flex"
        />
        <SourceButton
          icon="image"
          label="写真を選ぶ"
          loading={loading === "library"}
          disabled={loading !== null}
          onClick={() => libraryRef.current?.click()}
          className="flex"
        />
      </div>
      <PhotoInput
        inputRef={cameraRef}
        capture="environment"
        onChange={(event) => void handleFile(event, "camera")}
      />
      <PhotoInput
        inputRef={libraryRef}
        onChange={(event) => void handleFile(event, "library")}
      />

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </dialog>
  );
}

function SourceButton({
  icon,
  label,
  loading,
  disabled,
  onClick,
  className,
}: {
  icon: IconName;
  label: string;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  className: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`min-h-24 flex-col items-center justify-center gap-2 card px-3 py-4 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${className}`}
    >
      <Icon name={icon} className="size-7 text-brand" />
      {loading ? "読み込み中…" : label}
    </button>
  );
}

// 写真を選ぶ欄。上のボタンから開き、画面には出さない。iPhone でも開けるよう、display:none にはしない
function PhotoInput({
  inputRef,
  capture,
  onChange,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  capture?: "environment";
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  // 選ばずに戻ったときの合図（cancel）は外側へ伝わり、Esc と同じ合図としてダイアログまで閉じてしまうので、ここで止める
  useEffect(() => {
    const input = inputRef.current;
    const stop = (event: Event) => event.stopPropagation();
    input?.addEventListener("cancel", stop);
    return () => input?.removeEventListener("cancel", stop);
  }, [inputRef]);

  return (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      capture={capture}
      tabIndex={-1}
      aria-hidden="true"
      onChange={onChange}
      className="sr-only"
    />
  );
}
