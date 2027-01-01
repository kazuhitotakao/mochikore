"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { openModal } from "@/components/openModal";
import type { PhotoReading } from "@/types/api";
import type { SentPhoto } from "./readingPhoto";
import { SentPhotoImage } from "./SentPhotoImage";

// SC-22-4：読み取れなかった理由
const FAILURE_TITLES = {
  unreadable: "文字を読み取れませんでした",
  no_items: "項目が見つかりませんでした",
} as const;

type Props = {
  // 「写真から作成」（SC-06 から）・「写真から追加」（SC-08 から）
  title: string;
  photo: SentPhoto;
  // 読み取れなかった理由。読み取っている間は null
  failure: Exclude<PhotoReading["result"], "ok"> | null;
  // 「くわしく読む」で読み直せなかった理由（SC-22-12）。読み取れなかった理由の下に出す
  error: string | null;
  // 「×」・Esc・「やめる」。読み取っている間は前の面へ戻り、読み取れなかったときは確かめずに閉じる
  onClose: () => void;
  // D-311：同じ写真を読み直す。もう使ったときは null
  onReadInDetail: (() => void) | null;
  onCropAgain: () => void;
  onChooseAgain: () => void;
  onTypeIn: () => void;
};

/**
 * SC-22-3 読み取り中と、SC-22-4 読み取れなかったとき（F-53、D-306）。結果が届いても、写真の位置と見出しは変えない
 */
export function ReadingDialog({
  title,
  photo,
  failure,
  error,
  onClose,
  onReadInDetail,
  onCropAgain,
  onChooseAgain,
  onTypeIn,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const statusId = useId();

  // 後ろの面が一瞬見えないよう、描く前に開く
  useLayoutEffect(() => {
    openModal(ref.current);
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={statusId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 mx-auto h-dvh max-h-none w-full max-w-[640px] overflow-y-auto overscroll-contain bg-background p-0 text-foreground backdrop:bg-transparent open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-6">
        <h2 id={titleId} className="text-lg font-bold">
          {title}
        </h2>
        <DialogCloseButton onClick={onClose} />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-5 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <SentPhotoImage
          photo={photo}
          label="送った写真"
          className="h-auto max-h-[40dvh] w-auto max-w-3/5 rounded-xl border border-line"
        />
        {/* 読み取り中と読み取れなかったときで高さをそろえ、結果が届いても写真を動かさない */}
        <div className="flex min-h-72 w-full flex-col items-center gap-6">
          <div id={statusId} role="status" className="text-center">
            <p className="text-lg font-bold">
              {failure ? FAILURE_TITLES[failure] : "読み取っています…"}
            </p>
            {failure === null && (
              <p className="mt-1 text-sm text-muted">
                画面を開いたままお待ちください。
              </p>
            )}
            {error && (
              <p role="alert" className="mt-1 text-sm text-danger">
                {error}
              </p>
            )}
          </div>
          {failure === null ? (
            <>
              {/* 進んでいる印。動きを減らす設定では、回さずにゆっくり濃さを変える */}
              <span
                aria-hidden="true"
                className="size-9 rounded-full border-[3px] border-line border-t-brand motion-safe:animate-spin motion-reduce:animate-pulse"
              />
              <button type="button" onClick={onClose} className="btn-outline">
                やめる
              </button>
            </>
          ) : (
            <div className="flex w-full max-w-xs flex-col gap-3">
              {onReadInDetail && (
                <button
                  type="button"
                  onClick={onReadInDetail}
                  className="btn-outline"
                >
                  くわしく読む
                </button>
              )}
              <button
                type="button"
                onClick={onCropAgain}
                className="btn-outline"
              >
                切り抜き直す
              </button>
              <button
                type="button"
                onClick={onChooseAgain}
                className="btn-outline"
              >
                写真を選び直す
              </button>
              <button type="button" onClick={onTypeIn} className="btn-outline">
                自分で入力する
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
