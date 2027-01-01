import {
  encodeJpeg,
  loadPhotoFile,
  PhotoError,
  type Size,
} from "@/lib/photoFile";
import {
  outputSize,
  turnFrame,
  turnMatrix,
  turnedSize,
  wholeFrame,
  type Frame,
  type Turns,
} from "./photoFrame";

// SC-22-2・V-50：送る写真の長い辺と容量（2.5MB）。Laravel の条件と同じ
export const READING_MAX_SIDE = 2000;
export const READING_MAX_BYTES = 2_621_440;

// 画面で持つ写真の長い辺。スマホで撮った写真はほとんど縮めずに持ち、一部だけを切り抜いても字がつぶれないようにする。
// これより大きい canvas は、iPhone の Safari が描けない（4096px四方まで）
const WORKING_MAX_SIDE = 4096;

/** 読み取る写真と、右へ回した回数・読み取る所の枠。メモリだけに持ち、端末にもサーバーにも残さない（D-305・D-306） */
export type PhotoCrop = {
  photo: HTMLCanvasElement;
  turns: Turns;
  frame: Frame;
};

/** 送った写真（枠の中だけを作り直した JPEG の data URL）と、その大きさ（px）。画面の中だけで持つ（D-306） */
export type SentPhoto = Size & { src: string };

/** 選んだ写真を読み込む。使えない写真は、画面に出す理由を持つ PhotoError で失敗する（V-50） */
export async function loadReadingPhoto(file: File): Promise<PhotoCrop> {
  const photo = await loadPhotoFile(file, ({ width, height }) =>
    Math.min(1, WORKING_MAX_SIDE / Math.max(width, height)),
  );
  // 透明な部分（PNG など）は白い紙として扱う。そのままだと暗い地や JPEG の黒に重なり、黒い字が読めなくなる
  const context = photo.getContext("2d");
  if (context) {
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, photo.width, photo.height);
  }
  return { photo, turns: 0, frame: wholeFrame(photo) };
}

/** 「回す」：写真を右へ90度回す。枠は写真の同じ所を囲んだまま一緒に回る */
export function turnCrop({ photo, turns, frame }: PhotoCrop): PhotoCrop {
  return {
    photo,
    turns: ((turns + 1) % 4) as Turns,
    frame: turnFrame(turnedSize(photo, turns), frame),
  };
}

/** 回した写真の全体を、size（px）の大きさで canvas に描く */
export function drawWholePhoto(
  canvas: HTMLCanvasElement,
  size: Size,
  photo: HTMLCanvasElement,
  turns: Turns,
): void {
  const frame = wholeFrame(turnedSize(photo, turns));
  drawFrame(canvas, size, { photo, turns, frame });
}

/** 枠の中だけを、送る大きさの JPEG に作り直す */
export function exportReadingPhoto(crop: PhotoCrop): SentPhoto {
  const canvas = document.createElement("canvas");
  const size = outputSize(crop.frame, READING_MAX_SIDE);
  if (!drawFrame(canvas, size, crop)) {
    throw new PhotoError("写真を作れませんでした。もう一度お試しください。");
  }
  return { ...size, src: encodeJpeg(canvas, READING_MAX_BYTES) };
}

// 枠の中を、size（px）の大きさで canvas に描く。端末のメモリが足りず描けないときは false
function drawFrame(
  canvas: HTMLCanvasElement,
  size: Size,
  { photo, turns, frame }: PhotoCrop,
): boolean {
  // 大きさを入れ直すと、前に描いたものと座標の設定が消える
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.imageSmoothingQuality = "high";
  context.scale(canvas.width / frame.width, canvas.height / frame.height);
  context.translate(-frame.x, -frame.y);
  context.transform(...turnMatrix(photo, turns));
  context.drawImage(photo, 0, 0);
  return true;
}
