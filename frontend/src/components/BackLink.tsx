"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { goBackTo, isPreviousEntry } from "@/lib/backNavigation";
import { LinkPendingMark } from "./LinkPendingMark";

type Props = {
  href: string;
  // 行き先を矢印の横に書くとき（SC-15「← ログインへ」。メールから直接開いた人にも行き先が分かるように）
  label?: string;
};

// 共通2の「←」の矢印。SC-09の「←」（破棄の確認があるのでボタン）でも同じ形を使う。
// D-146：行き先を読み込んでいる間（pending）は、押したことが分かるよう矢印を薄く点滅させる
export function BackArrow({ pending = false }: { pending?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      // マウスを乗せると矢印だけ少し左へ動かし、戻る向きを示す。動きを減らす設定では動かさない
      className={`size-5.5 shrink-0 transition-transform motion-safe:group-hover:-translate-x-0.5 ${pending ? "opacity-50 motion-safe:animate-pulse" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

// Link の中に置き、移動の待ち（先読みしないので、行き先を読み込むまで）を矢印に出す。
// D-151：同じ間、丸の地も押した色のまま残す（LinkPendingMark）
function LinkArrow() {
  const { pending } = useLinkStatus();
  return <BackArrow pending={pending} />;
}

// 02_画面配置 共通2：前の画面へ戻る「←」。
// 直接開いたときにサイトの外へ出ないよう、履歴ではなく前の画面のURLへ移動する。
// D-146：ひとつ前の履歴が行き先と同じ画面なら、ブラウザの戻ると同じく手元の画面をすぐ出し、裏で読み直す
export function BackLink({ href, label }: Props) {
  const router = useRouter();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    // 新しいタブで開くなどの操作は、ブラウザに任せる
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !isPreviousEntry(href)
    ) {
      return;
    }
    event.preventDefault();
    goBackTo(router, href);
  }

  return (
    <Link
      href={href}
      prefetch={false}
      onClick={handleClick}
      aria-label={label ? undefined : "戻る"}
      // 見た目は globals.css の back-button（白い丸、44px）。押せる範囲も44px四方（tap-target、D-73・D-162）
      // 丸の左端を本文の左端にそろえ、下の見出しに少し近づける（画面の絵と同じ並び）
      className={`group -mb-1 self-start back-button tap-target ${
        label ? "pr-4 pl-3 text-sm font-medium" : ""
      }`}
    >
      <LinkArrow />
      {label}
      <LinkPendingMark />
    </Link>
  );
}
