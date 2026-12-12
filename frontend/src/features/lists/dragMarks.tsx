// リストの内容（SC-07）とまとめて追加のプレビュー（SC-07-26）で、ドラッグ中の行に重ねる印（D-168 で共通にした）。
// どちらも行（position: relative）の中に置き、押した操作は下の行へ通す

/** D-98：動かしている行の元の場所（収まる場所）を、緑の点線と薄い緑で示す（利用者の指示） */
export function DragInsertionMark() {
  return (
    <div
      aria-hidden="true"
      data-drag-insertion
      className="pointer-events-none absolute inset-x-0 inset-y-1 z-10 rounded-lg border-2 border-dashed border-brand/60 bg-brand-soft/70"
    />
  );
}
