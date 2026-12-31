import type { Size } from "@/lib/photoFile";

// SC-22-2・D-306：読み取る所の枠の計算。画面の大きさに左右されないよう、回した後の写真の左上から測った位置（px）で持つ

export type Frame = { x: number; y: number; width: number; height: number };

/** 枠のつかむ所。-1 は左・上、1 は右・下、0 はその向きを変えない。両方 0 なら、枠の中（枠ごと動かす） */
export type Grip = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

/** 写真を右へ90度回した回数 */
export type Turns = 0 | 1 | 2 | 3;

/** 初めは写真全体を囲む */
export function wholeFrame(photo: Size): Frame {
  return { x: 0, y: 0, width: photo.width, height: photo.height };
}

/**
 * つかんだ所を dx・dy だけ動かした後の枠。frame はつかんだときの枠。
 * 写真の外へは出さず、minSide より小さくしない（写真のほうが細ければ、その幅まで）。
 */
export function dragFrame(
  photo: Size,
  frame: Frame,
  grip: Grip,
  dx: number,
  dy: number,
  minSide: number,
): Frame {
  if (grip.x === 0 && grip.y === 0) {
    return {
      ...frame,
      x: clamp(frame.x + dx, 0, photo.width - frame.width),
      y: clamp(frame.y + dy, 0, photo.height - frame.height),
    };
  }
  const [x, width] = dragSide(
    frame.x,
    frame.width,
    grip.x,
    dx,
    photo.width,
    minSide,
  );
  const [y, height] = dragSide(
    frame.y,
    frame.height,
    grip.y,
    dy,
    photo.height,
    minSide,
  );
  return { x, y, width, height };
}

// 横・縦のどちらか1つの向きの、始まりの位置と長さ
function dragSide(
  start: number,
  length: number,
  grip: Grip["x"],
  delta: number,
  limit: number,
  minSide: number,
): [number, number] {
  const end = start + length;
  const min = Math.min(minSide, limit);
  if (grip === -1) {
    const next = clamp(start + delta, 0, Math.max(0, end - min));
    return [next, end - next];
  }
  if (grip === 1) {
    const next = clamp(end + delta, Math.min(limit, start + min), limit);
    return [start, next - start];
  }
  return [start, length];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 回した後の写真の大きさ */
export function turnedSize(photo: Size, turns: Turns): Size {
  return turns % 2 === 0
    ? { width: photo.width, height: photo.height }
    : { width: photo.height, height: photo.width };
}

/** 写真を右へ90度回したときの枠。写真の同じ所を囲み続ける。photo は回す前の大きさ */
export function turnFrame(photo: Size, frame: Frame): Frame {
  return {
    x: photo.height - (frame.y + frame.height),
    y: frame.x,
    width: frame.height,
    height: frame.width,
  };
}

/**
 * 回していない写真の上の点を、回した後の写真の上の点へ移す行列（canvas の transform に渡す順の6つの数）。
 * 角度から計算すると端が0.0…1px だけずれるので、ちょうどの数で持つ。
 */
export function turnMatrix(
  photo: Size,
  turns: Turns,
): [number, number, number, number, number, number] {
  switch (turns) {
    case 0:
      return [1, 0, 0, 1, 0, 0];
    case 1:
      return [0, 1, -1, 0, photo.height, 0];
    case 2:
      return [-1, 0, 0, -1, photo.width, photo.height];
    case 3:
      return [0, -1, 1, 0, 0, photo.width];
  }
}

/** 写真を area いっぱいに収めるときの、写真の1px の長さ */
export function fitScale(photo: Size, area: Size): number {
  return Math.min(area.width / photo.width, area.height / photo.height);
}

/** 枠の中を、長い辺が maxSide までに収まる大きさにする。小さい写真は引き伸ばさない */
export function outputSize(frame: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / Math.max(frame.width, frame.height));
  return {
    width: Math.max(1, Math.round(frame.width * scale)),
    height: Math.max(1, Math.round(frame.height * scale)),
  };
}
