// 端末の写真を読み込み、送る JPEG に作り直す。写真の設定（SC-12-13、D-128）と写真の読み取り（SC-22、D-305）で使う。
// 作り直すと撮影場所などの情報（Exif）も消えるので、写真の中身のほかは Laravel へ渡らない。

export type Size = { width: number; height: number };

// 選べる元の写真の容量。読み込みでブラウザが重くならないよう、スマホで撮った写真が収まる大きさにする
export const PHOTO_MAX_BYTES = 20 * 1024 * 1024;

const UNREADABLE_MESSAGE =
  "この写真は読み込めませんでした。別の写真を選んでください。";

const JPEG_PREFIX = "data:image/jpeg;base64,";
// 容量に収まるまで、少しずつ画質を下げる
const JPEG_QUALITIES = [0.86, 0.76, 0.66, 0.56, 0.46, 0.36];

/** 画面にそのまま出せる理由を持つエラー */
export class PhotoError extends Error {}

/** 写真を扱う処理の失敗から、画面に出す理由を作る。思わぬ失敗（メモリ不足など）は、読み込めなかったことにする */
export function photoErrorMessage(failure: unknown): string {
  return failure instanceof PhotoError ? failure.message : UNREADABLE_MESSAGE;
}

/**
 * 選んだ写真を読み込み、scaleOf が返す倍率に縮めた canvas にする（倍率は元の写真の大きさから決める）。
 * 向き（Exif の回転）はブラウザが直して読む。
 */
export async function loadPhotoFile(
  file: File,
  scaleOf: (photo: Size) => number,
): Promise<HTMLCanvasElement> {
  if (!file.type.startsWith("image/")) {
    throw new PhotoError("写真の画像を選んでください。");
  }
  if (file.size > PHOTO_MAX_BYTES) {
    throw new PhotoError("20MBまでの写真を選んでください。");
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    // 読めない形式（ブラウザが対応していない写真など）は、ここで失敗する
    await image.decode().catch(() => {
      throw new PhotoError(UNREADABLE_MESSAGE);
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) throw new PhotoError(UNREADABLE_MESSAGE);

    const scale = scaleOf({ width, height });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new PhotoError(UNREADABLE_MESSAGE);
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** canvas を、maxBytes に収まる JPEG の data URL にする。収まるまで画質を下げる */
export function encodeJpeg(
  canvas: HTMLCanvasElement,
  maxBytes: number,
): string {
  for (const quality of JPEG_QUALITIES) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.startsWith(JPEG_PREFIX) && decodedBytes(url) <= maxBytes) {
      return url;
    }
  }
  throw new PhotoError("写真を作れませんでした。別の写真を選んでください。");
}

// base64 の文字の長さから、元のバイト数を出す
function decodedBytes(dataUrl: string): number {
  const body = dataUrl.slice(JPEG_PREFIX.length);
  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  return (body.length / 4) * 3 - padding;
}
