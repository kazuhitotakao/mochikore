"use client";

import { useLayoutEffect, useRef } from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { openModal } from "@/components/openModal";
import type { SentPhoto } from "./readingPhoto";
import { SentPhotoImage } from "./SentPhotoImage";

type Props = {
  photo: SentPhoto;
  onClose: () => void;
  onCropAgain: () => void;
};

/**
 * SC-22-5「広げる」：送った写真を画面いっぱいに出す。暗い地は読み取る所の選択（SC-22-2）と同じ。
 * 縦に長い写真は、ダイアログの中を動かして見る（カーソルがダイアログにあるので、矢印キーでも動かせる）
 */
export function PhotoViewDialog({ photo, onClose, onCropAgain }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    openModal(ref.current);
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label="送った写真"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 mx-auto h-dvh max-h-none w-full max-w-[640px] overflow-y-auto overscroll-contain bg-overlay p-0 text-background backdrop:bg-overlay/50 open:flex open:flex-col"
    >
      {/* 「×」は、後ろの確認画面の「×」と同じ場所に置く（見出しの1行と同じ高さ） */}
      <div className="sticky top-0 z-10 flex min-h-13 shrink-0 items-start justify-end bg-overlay px-5 pt-6">
        <DialogCloseButton onClick={onClose} onDark />
      </div>
      <div className="flex flex-1 items-center py-3">
        <SentPhotoImage
          photo={photo}
          label="送った写真"
          className="h-auto w-full"
        />
      </div>
      <div className="sticky bottom-0 shrink-0 rounded-t-3xl bg-background px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-foreground">
        <button type="button" onClick={onCropAgain} className="btn-outline">
          切り抜き直す
        </button>
      </div>
    </dialog>
  );
}
