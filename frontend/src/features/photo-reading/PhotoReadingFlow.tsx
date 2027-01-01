"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { focusMenuButton, useInputModality } from "@/components/menuFocus";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { goBackTo } from "@/lib/backNavigation";
import { photoErrorMessage } from "@/lib/photoFile";
import type { PhotoReading } from "@/types/api";
import { PhotoCropDialog } from "./PhotoCropDialog";
import { PhotoSourceDialog } from "./PhotoSourceDialog";
import { ReadingDialog } from "./ReadingDialog";
import {
  exportReadingPhoto,
  type PhotoCrop,
  type SentPhoto,
} from "./readingPhoto";
import {
  reviewOf,
  stepAfterReading,
  type ResultStep,
  type Step,
} from "./readingStep";
import type {
  RegisterTarget,
  ReviewDialog,
  ReviewHandle,
} from "./ReviewDialog";
import { useBackToClose } from "./useBackToClose";

// SC-22-3：1分待っても届かなければ、前の面へ戻して理由を出す（AI は45秒・窓口は55秒で打ち切るので、それより長くする）
const READING_TIMEOUT_MS = 60_000;

// 確認画面の部品は並べ替えを含んで大きいので、この流れを開いてから読み込む（写真を使わない人の SC-06・SC-07 を重くしない）
const loadReviewDialog = async () =>
  (await import("./ReviewDialog")).ReviewDialog;

type Props = {
  // 最初の面（SC-22-1）の見出し。「写真から作成」（SC-06 から）・「写真から追加」（SC-08 から）
  title: string;
  // 開いた入口のボタン。閉じたらカーソルを戻す
  entrance: RefObject<HTMLButtonElement | null>;
  // 開発用の仮の読み取りか（D-305）。写真を送る前の説明（SC-22-2）を替える
  isFakeAi: boolean;
  // 登録する先。新しいリスト（SC-06 から）か、今あるリスト（SC-08 から）
  target: RegisterTarget;
  onClose: () => void;
};

/**
 * SC-22 写真から作成・追加（F-53、D-306）。写真を選び、読み取る所を決め、読み取った項目を確かめて登録する。
 * 開いている間だけ置き、閉じたら親が外す。写真と読み取った内容は useState だけに持ち、localStorage・Cache Storage に入れない（D-306）。
 * ListForm などの <form> の外に置く（中に置くと、この中の入力欄の Enter で後ろのフォームまで送られる）
 */
export function PhotoReadingFlow({
  title,
  entrance,
  isFakeAi,
  target,
  onClose,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const [choosing, setChoosing] = useState(true);
  const [step, setStep] = useState<Step>({ name: "crop" });
  const [error, setError] = useState<string | null>(null);
  const [Review, setReview] = useState<typeof ReviewDialog | null>(null);
  const reviewRef = useRef<ReviewHandle>(null);
  // 読み取り中の通信。「やめる」・閉じたときに打ち切り、後から届いた結果で画面を変えない
  const request = useRef<AbortController | null>(null);
  const removeHistory = useBackToClose(crop !== null, handleBack);
  const review = reviewOf(step);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    // 写真を選んでいる間に済ませておく。読み込めなければ、「読み取る」を押したときにもう一度読み込む
    loadReviewDialog().catch(() => {});
  }, []);

  // D-297：SC-22-2 からの面を開いた元のボタンは、前の面と一緒に消えているので、閉じたら入口へカーソルを戻す。
  // 指・マウスで閉じたときは動かさない（D-189）
  useInputModality();
  useEffect(() => {
    const button = entrance.current;
    return () => focusMenuButton(button);
  }, [entrance]);

  function close() {
    removeHistory();
    onClose();
  }

  // ブラウザの戻る（端からのスワイプも）。読み取り中は「やめる」と同じ、確認画面は破棄を確かめる
  function handleBack(): "stay" | void {
    if (step.name === "reading") {
      cancelReading();
      return "stay";
    }
    if (step.name === "review") return reviewRef.current?.back();
    onClose();
  }

  // 写真と枠は残して、読み取る所の選択（SC-22-2）へ戻る
  function returnToCrop(message: string | null = null) {
    setStep({ name: "crop" });
    setError(message);
  }

  // 読み取る前の面へ戻る。「くわしく読む」なら、前の結果と直した内容に戻る（D-311）
  function returnFromReading(
    previous: ResultStep | null,
    message: string | null = null,
  ) {
    if (previous === null) {
      returnToCrop(message);
      return;
    }
    setStep(previous);
    setError(message);
  }

  function cancelReading() {
    request.current?.abort();
    returnFromReading(step.name === "reading" ? step.previous : null);
  }

  async function read(chosen: PhotoCrop) {
    let photo: SentPhoto;
    try {
      photo = exportReadingPhoto(chosen);
    } catch (failure) {
      setError(photoErrorMessage(failure));
      return;
    }
    await send(photo, null);
  }

  // D-311：同じ写真を、よく読めるモデルで読み直す。写真1枚につき1回
  function readInDetail() {
    if (step.name !== "failed" && step.name !== "review") return;
    if (!step.isDetailed) void send(step.photo, step);
  }

  async function send(photo: SentPhoto, previous: ResultStep | null) {
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setStep({ name: "reading", photo, previous });
    try {
      // 読み取った後に確認画面を開けないことがないよう、送る前に読み込みを終える
      const loaded = await loadReviewDialog();
      setReview(() => loaded);
      const reading = await clientApi<PhotoReading>("/ai/list-photos", {
        method: "POST",
        body: {
          photo: photo.src,
          ...(previous !== null && { is_detailed: true }),
        },
        // リストは変えないので、後ろの画面の読み直しを待たせない
        mutates: false,
        timeoutMs: READING_TIMEOUT_MS,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const next = stepAfterReading(photo, reading, previous);
      setStep(next.step);
      setError(next.error);
    } catch (failure) {
      if (controller.signal.aborted) return;
      returnFromReading(
        previous,
        redirectIfAuthError(failure) ? null : readingErrorMessage(failure),
      );
    }
  }

  return (
    <>
      {/* 読み取り中と読み取れなかったときの面は、この上か確認画面の上に重ねる（戻ったときに、写真と枠・直した内容が残る） */}
      {crop && review === null && (
        <PhotoCropDialog
          crop={crop}
          onCropChange={setCrop}
          isFakeAi={isFakeAi}
          error={step.name === "crop" ? error : null}
          onClose={close}
          onChooseAgain={() => setChoosing(true)}
          onRead={() => void read(crop)}
        />
      )}
      {review && Review && (
        <Review
          // 「くわしく読む」で結果が入れ替わったら、初めの状態から作り直す（D-311）
          key={review.reading.reading_id}
          ref={reviewRef}
          photo={review.photo}
          reading={review.reading}
          target={target}
          readingError={error}
          onReadInDetail={review.isDetailed ? null : readInDetail}
          onClose={close}
          onCropAgain={() => returnToCrop()}
          // SC-22-10：作ったリストの内容（SC-07）へ。戻るでこの画面に戻らないよう置き換える（SC-06 の保存と同じ）
          onCreated={({ id }) =>
            removeHistory(() => goBackTo(router, `/lists/${id}`, "replace"))
          }
          // SC-22-10：後ろのリスト（SC-07）に足す。この流れと SC-08 は、呼ぶ側が閉じる
          onAdded={(result) => {
            removeHistory();
            if (target.kind === "existing") target.onAdded(result);
          }}
        />
      )}
      {(step.name === "reading" || step.name === "failed") && (
        <ReadingDialog
          title={title}
          photo={step.photo}
          failure={step.name === "failed" ? step.failure : null}
          error={step.name === "failed" ? error : null}
          onReadInDetail={
            step.name === "failed" && !step.isDetailed ? readInDetail : null
          }
          onClose={step.name === "failed" ? close : cancelReading}
          onCropAgain={() => returnToCrop()}
          onChooseAgain={() => setChoosing(true)}
          onTypeIn={() => {
            if (step.name !== "failed") return;
            // スマホでキーボードを出すには、押した操作の中で欄まで描いてカーソルを置く必要がある
            const { photo, reading, isDetailed } = step;
            flushSync(() => {
              setStep({ name: "review", photo, reading, isDetailed });
              setError(null);
            });
            reviewRef.current?.startTyping();
          }}
        />
      )}
      {choosing && (
        <PhotoSourceDialog
          title={title}
          // 「選び直す」から開いて選ばずに閉じたら、開く前の面に戻る
          onClose={crop ? () => setChoosing(false) : close}
          onChosen={(chosen) => {
            setCrop(chosen);
            setChoosing(false);
            returnToCrop();
          }}
        />
      )}
    </>
  );
}

// SC-22-12：読み取れなかった理由。上限・使えないとき・AI側の失敗は、Laravel の文をそのまま出す
function readingErrorMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  switch (failure.code) {
    case "ai_unavailable":
    case "ai_read_failed":
    case "too_many_requests":
      return failure.message;
    case "validation_error":
      return failure.errors.photo?.[0] ?? failure.message;
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}
