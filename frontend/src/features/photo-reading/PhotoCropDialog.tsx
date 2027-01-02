"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { Icon } from "@/components/Icon";
import { openModal } from "@/components/openModal";
import type { Size } from "@/lib/photoFile";
import { CropFrame } from "./CropFrame";
import { fitScale, turnedSize } from "./photoFrame";
import { drawWholePhoto, turnCrop, type PhotoCrop } from "./readingPhoto";

type Props = {
  crop: PhotoCrop;
  onCropChange: (crop: PhotoCrop) => void;
  // 開発用の仮の読み取りか（D-305）
  isFakeAi: boolean;
  // 読み取れなかった理由（SC-22-12）。「読み取る」のすぐ上に出す
  error: string | null;
  onClose: () => void;
  onChooseAgain: () => void;
  onRead: () => void;
};

/**
 * SC-22-2 読み取る所の選択（F-53、D-306）。全画面（パソコンは中央に最大640px）で、写真に重ねた枠の中だけを読み取る。
 * 「×」・Esc では、確かめずに閉じる
 */
export function PhotoCropDialog({
  crop,
  onCropChange,
  isFakeAi,
  error,
  onClose,
  onChooseAgain,
  onRead,
}: Props) {
  const { photo, turns, frame } = crop;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleId = useId();
  // 写真を置ける広さ。測るまでは null
  const [stage, setStage] = useState<Size | null>(null);
  const size = turnedSize(photo, turns);
  const scale = stage ? fitScale(size, stage) : 0;

  // 写真を選ぶ面（SC-22-1）が消えてから開くまでに、後ろの画面が一瞬見えないよう、描く前に開く
  useLayoutEffect(() => {
    openModal(dialogRef.current);
  }, []);

  // 広さは画面の幅・下の欄の高さで変わるので、測ってから写真の大きさを決める
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setStage({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || scale === 0) return;
    // 高精細の画面でもぼやけないよう、画素の数を合わせる
    const pixels = scale * window.devicePixelRatio;
    const { width, height } = turnedSize(photo, turns);
    drawWholePhoto(
      canvas,
      {
        width: Math.max(1, Math.round(width * pixels)),
        height: Math.max(1, Math.round(height * pixels)),
      },
      photo,
      turns,
    );
  }, [photo, turns, scale]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 mx-auto h-dvh max-h-none w-full max-w-[640px] overflow-y-auto overscroll-contain bg-overlay p-0 text-background backdrop:bg-overlay/50 open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-6">
        <h2 id={titleId} className="text-lg font-bold">
          読み取る所を選ぶ
        </h2>
        <DialogCloseButton onClick={onClose} onDark />
      </div>

      {/* 左右は、端のつかむ所（枠の外へ22px）が画面の端にかからない幅を空ける。低い画面（スマホの横向き）では
          写真の高さを残し、ダイアログの中を動かす。指で動かす間は、画面をスクロール・拡大させない */}
      <div
        ref={stageRef}
        className="flex min-h-48 flex-1 touch-none items-center justify-center px-8 py-7 select-none [-webkit-touch-callout:none]"
      >
        <div
          className="relative shrink-0"
          style={{ width: size.width * scale, height: size.height * scale }}
        >
          <canvas ref={canvasRef} className="absolute inset-0 size-full" />
          {scale > 0 && (
            <CropFrame
              photo={size}
              frame={frame}
              scale={scale}
              onChange={(next) => onCropChange({ ...crop, frame: next })}
            />
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-col gap-3 rounded-t-3xl bg-background px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-foreground">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onCropChange(turnCrop(crop))}
            className="tap-target gap-1.5 btn-outline btn-sm"
          >
            <Icon name="refresh" className="size-4" />
            回す
          </button>
          <button
            type="button"
            onClick={onChooseAgain}
            className="tap-target gap-1.5 btn-outline btn-sm"
          >
            <Icon name="image" className="size-4" />
            選び直す
          </button>
        </div>
        {/* D-310：外部のAIへ送ることは毎回出す。AIの会社の名前は、プライバシーポリシー（SC-16）だけに書く */}
        <p className="text-sm text-pretty whitespace-pre-line text-muted">
          {isFakeAi
            ? "開発用の見本を出します。写真は外部へ送りません。"
            : "枠の中だけを外部のAIに送って読み取ります。\n写真はもちこれに残りません。\n名前や連絡先は、枠の外にしてください。"}
        </p>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button type="button" onClick={onRead} className="btn-primary">
          読み取る
        </button>
      </div>
    </dialog>
  );
}
