import type { PhotoReading } from "@/types/api";
import type { SentPhoto } from "./readingPhoto";

// D-311：「くわしく読む」で項目を読み取れず、前の結果を残したとき
export const DETAILED_FOUND_NOTHING_MESSAGE =
  "くわしく読んでも、項目を読み取れませんでした。";

/** 送った写真と、読み取った結果。isDetailed は「くわしく読む」を使い終えた写真（1枚につき1回、D-311） */
type Result = {
  photo: SentPhoto;
  reading: PhotoReading;
  isDetailed: boolean;
};

/** 読み取った結果を出している面。読み取れなかったとき（SC-22-4）と、確認画面（SC-22-5〜12） */
export type ResultStep =
  | (Result & {
      name: "failed";
      failure: Exclude<PhotoReading["result"], "ok">;
    })
  | (Result & { name: "review" });

/** 写真を選んだ後の面。「くわしく読む」で読み直している間は、前の結果の面を previous に残す */
export type Step =
  | { name: "crop" }
  | { name: "reading"; photo: SentPhoto; previous: ResultStep | null }
  | ResultStep;

/** 開いている確認画面。読み直している間も、直した内容をなくさないよう開いたままにする */
export function reviewOf(
  step: Step,
): Extract<ResultStep, { name: "review" }> | null {
  if (step.name === "review") return step;
  return step.name === "reading" && step.previous?.name === "review"
    ? step.previous
    : null;
}

/**
 * 結果が届いた後の面。「くわしく読む」なら、前の結果（previous）と入れ替える。
 * くわしく読んでも項目がなかったときは、確認画面の内容をなくさないよう、前の結果を残して知らせる（D-311）
 */
export function stepAfterReading(
  photo: SentPhoto,
  reading: PhotoReading,
  previous: ResultStep | null,
): { step: ResultStep; error: string | null } {
  const isDetailed = previous !== null;
  if (reading.result === "ok")
    return {
      step: { name: "review", photo, reading, isDetailed },
      error: null,
    };
  if (previous?.name === "review")
    return {
      step: { ...previous, isDetailed },
      error: DETAILED_FOUND_NOTHING_MESSAGE,
    };
  return {
    step: {
      name: "failed",
      photo,
      reading,
      failure: reading.result,
      isDetailed,
    },
    error: null,
  };
}
