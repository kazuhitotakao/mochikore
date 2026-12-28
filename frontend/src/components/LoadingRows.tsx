import type { ReactNode } from "react";

type Props = {
  rows?: number;
  withSelection?: boolean;
  // D-173：リストの内容（SC-07）・まとめ表示（SC-20）を初めて開くときの骨組み。行とチェック欄の四角を項目の行と同じ大きさ
  // （文字の大きさ、D-153。下の線の1pxは行の外）にし、待ちが長いときだけ出す。読み上げ（読み込み中）は骨組みの側で行う
  listItems?: boolean;
  // D-173：まとめ表示の各リストの見出しの場所。項目の線と一緒に出す（別々に出すと、見出しだけ先に見えることがある）
  head?: ReactNode;
};

// D-73（利用者の指示）：短い待ち時間の文字の点滅を避け、候補と同じ高さで場所を保つ。
export function LoadingRows({
  rows = 3,
  withSelection = false,
  listItems = false,
  head,
}: Props) {
  const lines = (
    <div
      aria-hidden="true"
      className={listItems ? "loading-rows-late" : "loading-rows"}
    >
      {head}
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className={`flex items-center border-b border-line-soft ${listItems ? "box-content h-12 gap-2 xsmall:h-10 large:h-14 xlarge:h-16" : "h-11 gap-3"}`}
        >
          {withSelection && (
            <span className="size-6 shrink-0 rounded-full border-2 border-line-soft" />
          )}
          {listItems && (
            <span className="size-5 shrink-0 rounded-[35%] border-[1.5px] border-line-soft large:size-6 xlarge:size-7" />
          )}
          <span
            className={`h-3 rounded bg-sunken ${index % 2 === 0 ? "w-2/5" : "w-3/5"}`}
          />
        </div>
      ))}
    </div>
  );

  if (listItems) return lines;

  return (
    <div role="status">
      <span className="sr-only">候補を準備しています。</span>
      {lines}
    </div>
  );
}
