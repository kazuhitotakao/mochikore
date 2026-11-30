import Link from "next/link";
import type { ComponentProps } from "react";
import { LinkPendingMark } from "./LinkPendingMark";

/**
 * D-151：画面を移るリンク。next/link と同じ使い方で、押してから次の画面が出るまで押した色を残す（LinkPendingMark）。
 * Server Component からも使えるよう、ここには 'use client' を付けない
 */
export function AppLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <LinkPendingMark />
    </Link>
  );
}
