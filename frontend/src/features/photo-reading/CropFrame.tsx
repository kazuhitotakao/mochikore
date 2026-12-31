"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { Size } from "@/lib/photoFile";
import { dragFrame, type Frame, type Grip } from "./photoFrame";

type Props = {
  // 回した後の写真の大きさ
  photo: Size;
  frame: Frame;
  // 写真の1px が、画面の何px か
  scale: number;
  onChange: (frame: Frame) => void;
};

// 枠をこれより小さくしない（画面の上の長さ）。四隅の印が重ならず、中もつかめる大きさ
const MIN_SIDE = 44;
// 矢印キー1回で動かす量（画面の上の長さ）。Shift を押していれば大きく動かす（SC-12-13 と同じ）
const KEY_STEP = 8;
const KEY_STEP_LARGE = 32;
const KEY_MOVES: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

// つかむ所の名前（data-grip）と、動かす向き
const GRIPS: Record<string, Grip> = {
  whole: { x: 0, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  "top-left": { x: -1, y: -1 },
  "top-right": { x: 1, y: -1 },
  "bottom-left": { x: -1, y: 1 },
  "bottom-right": { x: 1, y: 1 },
};

// 辺と角は細い線なので、線の外へ22px・内へ22pxを押せるようにする（D-73 の44px）。
// 小さい枠では、枠ごと動かす真ん中が残るよう、内側を枠の4分の1までにする
const EDGES = [
  {
    grip: "top",
    area: "inset-x-[min(22px,25%)] -top-[22px] h-[calc(22px+min(22px,25%))] cursor-ns-resize",
  },
  {
    grip: "bottom",
    area: "inset-x-[min(22px,25%)] -bottom-[22px] h-[calc(22px+min(22px,25%))] cursor-ns-resize",
  },
  {
    grip: "left",
    area: "inset-y-[min(22px,25%)] -left-[22px] w-[calc(22px+min(22px,25%))] cursor-ew-resize",
  },
  {
    grip: "right",
    area: "inset-y-[min(22px,25%)] -right-[22px] w-[calc(22px+min(22px,25%))] cursor-ew-resize",
  },
];

const CORNERS = [
  {
    grip: "top-left",
    label: "左上",
    area: "-top-[22px] -left-[22px] cursor-nwse-resize",
    mark: "top-[18px] left-[18px] border-t-4 border-l-4",
  },
  {
    grip: "top-right",
    label: "右上",
    area: "-top-[22px] -right-[22px] cursor-nesw-resize",
    mark: "top-[18px] right-[18px] border-t-4 border-r-4",
  },
  {
    grip: "bottom-left",
    label: "左下",
    area: "-bottom-[22px] -left-[22px] cursor-nesw-resize",
    mark: "bottom-[18px] left-[18px] border-b-4 border-l-4",
  },
  {
    grip: "bottom-right",
    label: "右下",
    area: "-right-[22px] -bottom-[22px] cursor-nwse-resize",
    mark: "right-[18px] bottom-[18px] border-r-4 border-b-4",
  },
];

/**
 * SC-22-2 の読み取る所の枠（D-306）。写真と同じ大きさの入れ物の中に置く。
 * 角・辺は広げる・縮める、中は枠ごと動かす。キーボードでは、枠か角を選んで矢印キーで動かす
 */
export function CropFrame({ photo, frame, scale, onChange }: Props) {
  // つかんでいる指・マウスと、つかんだときの場所・枠。いつもつかんだときの枠から計算し、
  // 写真の端に当たってから指を戻しても、枠と指がずれないようにする
  const drag = useRef<{
    pointerId: number;
    grip: Grip;
    x: number;
    y: number;
    frame: Frame;
  } | null>(null);

  // dx・dy は画面の上の長さ
  function moveGrip(start: Frame, grip: Grip, dx: number, dy: number) {
    onChange(
      dragFrame(photo, start, grip, dx / scale, dy / scale, MIN_SIDE / scale),
    );
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    const area = event.target as HTMLElement;
    const grip = GRIPS[area.dataset.grip ?? ""];
    // 2本目の指・右クリックでは動かさない
    if (!grip || drag.current || event.button !== 0) return;
    area.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      grip,
      x: event.clientX,
      y: event.clientY,
      frame,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    moveGrip(
      start.frame,
      start.grip,
      event.clientX - start.x,
      event.clientY - start.y,
    );
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const grip = GRIPS[(event.target as HTMLElement).dataset.grip ?? ""];
    const move = KEY_MOVES[event.key];
    if (!grip || !move) return;
    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    moveGrip(frame, grip, move.x * step, move.y * step);
  }

  const place = {
    left: frame.x * scale,
    top: frame.y * scale,
    width: frame.width * scale,
    height: frame.height * scale,
  };

  return (
    <>
      {/* 枠の外を暗くして、読み取る範囲を示す */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          style={place}
          className="absolute ring-[100vmax] ring-overlay/60"
        />
      </div>
      <div
        style={place}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={handleKeyDown}
        className="absolute"
      >
        <div
          data-grip="whole"
          tabIndex={0}
          role="group"
          aria-label="読み取る枠。矢印キーで動かします"
          className="absolute inset-0 cursor-move border border-background/80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-background"
        />
        {EDGES.map(({ grip, area }) => (
          <div key={grip} data-grip={grip} className={`absolute ${area}`} />
        ))}
        {CORNERS.map(({ grip, label, area, mark }) => (
          <div
            key={grip}
            data-grip={grip}
            tabIndex={0}
            role="group"
            aria-label={`枠の${label}の角。矢印キーで広げる・縮める`}
            className={`absolute size-[calc(22px+min(22px,25%))] rounded-md focus-visible:outline-2 focus-visible:outline-background ${area}`}
          >
            <span
              className={`pointer-events-none absolute size-5 border-background ${mark}`}
            />
          </div>
        ))}
      </div>
    </>
  );
}
