import type { ReactNode } from "react";
import { PinnedTopRow } from "./PinnedTopRow";

// 見出し（h1）に付ける id。1つの画面に見出しは1つなので、どの画面でも同じ名前を使う
export const PAGE_HEADING_ID = "page-heading";

type Props = {
  // 左端の「←」（BackLink）
  back: ReactNode;
  // 見出し（h1）の文字。見出しが行の下に隠れたら「←」の右に出す
  title: string;
};

/**
 * 共通2・D-193（利用者の指示）：「←」と見出しだけの画面でも、「←」の行をスクロールしても画面の上に残す
 * （SC-07 などの D-154 と同じ。見出しが隠れたら行に見出しを出し、行の真ん中を押すと先頭へ戻る）。
 * 見出しには PAGE_HEADING_ID を付ける。上に残ったときの上下の余白（8px）は負の余白と組にし、
 * 「←」（BackLink の -mb-1）だけを置いていたときと見出しの位置を変えない
 */
export function PageTopRow({ back, title }: Props) {
  return (
    <PinnedTopRow
      className="-mt-2 -mb-3 items-start py-2"
      back={back}
      heading={{ id: PAGE_HEADING_ID, title }}
    />
  );
}
