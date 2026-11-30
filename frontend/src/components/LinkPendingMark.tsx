"use client";

import { useLinkStatus } from "next/link";

/**
 * D-151：押したリンクの次の画面が出るまで（Next.js が行き先を読み込んでいる間）、リンクの中に見えない印を置く。
 * globals.css の pressed（press・text-link・btn-* など）が :has([data-link-pending]) で見て、押した色を残す。
 * 一度開いた画面・骨組みのある画面（D-148）はすぐ出るので、印は付かない。並びを変えないよう hidden にする
 */
export function LinkPendingMark() {
  const { pending } = useLinkStatus();
  return pending ? <span data-link-pending hidden /> : null;
}
