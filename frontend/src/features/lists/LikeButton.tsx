"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { PublicLikeState } from "@/types/api";
import { useVerifiedUserGate } from "./useVerifiedUserGate";

type Props = {
  publicListId: number;
  // 最後に読んだ API-16 の値（使い回した画面の読み直しで変わる、D-148）
  liked: boolean;
  count: number;
  loggedIn: boolean;
  emailVerified: boolean;
  // 保存できた状態。使い回したときに出す内容として覚える（D-148）
  onSaved: (state: PublicLikeState) => void;
  onError: (message: string) => void;
};

type Shown = { liked: boolean; count: number };

/**
 * SC-11 の「いいね」（API-84・85、D-203）。押した瞬間に表示を変え、保存は裏で送る（D-146 と同じく待たせない）。
 * 送っている間に押し直したら、最後に押した状態になるまで順に送る。ログイン・メール認証は押した時点で確かめる
 */
export function LikeButton({
  publicListId,
  liked,
  count,
  loggedIn,
  emailVerified,
  onSaved,
  onError,
}: Props) {
  const router = useRouter();
  const redirectOnAuthError = useAuthErrorRedirect();
  const requireVerifiedUser = useVerifiedUserGate(loggedIn, emailVerified);
  const [shown, setShown] = useState<Shown>({ liked, count });
  const [busy, setBusy] = useState(false);
  // 読み直しで届いた値は、送っていないときだけ取り込む（送っている間は、押した表示を保つ）
  const [received, setReceived] = useState<Shown>({ liked, count });
  if (received.liked !== liked || received.count !== count) {
    setReceived({ liked, count });
    if (!busy) setShown({ liked, count });
  }
  // 送っている間に押された、最後の状態
  const wanted = useRef<boolean | null>(null);
  const sending = useRef(false);

  async function toggle() {
    if (!requireVerifiedUser()) return;
    const next = !shown.liked;
    setShown((current) => ({
      liked: next,
      count: Math.max(0, current.count + (next ? 1 : -1)),
    }));
    wanted.current = next;
    if (sending.current) return;

    sending.current = true;
    setBusy(true);
    const currentPath = window.location.pathname + window.location.search;
    let last = null as PublicLikeState | null;
    try {
      while (wanted.current !== null && wanted.current !== last?.is_liked) {
        last = await clientApi<PublicLikeState>(
          `/public/lists/${publicListId}/like`,
          { method: wanted.current ? "PUT" : "DELETE" },
        );
      }
      if (last) {
        setShown({ liked: last.is_liked, count: last.likes_count });
        onSaved(last);
      }
    } catch (failure) {
      if (redirectOnAuthError(failure, currentPath)) return;
      // 公開が終わった・取り下げられたときは、画面ごと読み直して「ページが見つかりません」を出す（D-43）
      if (failure instanceof ApiError && failure.code === "not_found") {
        router.refresh();
        return;
      }
      // 保存できた最後の状態に戻す（1回も保存できなければ、読み込んだときの状態）
      setShown(
        last
          ? { liked: last.is_liked, count: last.likes_count }
          : { liked, count },
      );
      onError(NETWORK_ERROR_MESSAGE);
    } finally {
      wanted.current = null;
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      aria-pressed={shown.liked}
      onClick={() => void toggle()}
      className={`btn-outline btn-sm tap-target gap-1.5 rounded-full ${shown.liked ? "bg-brand-soft!" : ""}`}
    >
      <Icon
        name="heart"
        className={`size-4 ${shown.liked ? "fill-current" : ""}`}
      />
      いいね
      {shown.count > 0 && <span className="tabular-nums">{shown.count}</span>}
    </button>
  );
}
