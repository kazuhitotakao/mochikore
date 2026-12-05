"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { useReusedValue } from "@/lib/pageReuse";
import type { Invitation } from "@/types/api";
import { JoinInvitation } from "./JoinInvitation";

type Props = {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  token: string;
  invitation: Invitation;
  displayName: string;
};

/**
 * SC-19 共同編集への招待。D-148：使い回して出したときは、裏で招待の内容（API-61）だけを読み直す
 * （画面ごとの読み直しは、手元に残したほかの画面も捨ててしまうため）。
 * 止めた・期限切れのリンクは、画面ごと読み直して「ページが見つかりません」を出す（共通9）
 */
export function JoinInvitationScreen({
  renderId,
  token,
  invitation: initialInvitation,
  displayName,
}: Props) {
  const router = useRouter();
  const handleFailure = useReusedReadFailure();
  const invitation = useReusedValue(
    renderId,
    `/invites/${token}`,
    initialInvitation,
    () => clientApi<Invitation>(`/invites/${token}`),
    handleFailure,
  );
  const joinedListId =
    invitation.status === "owner" || invitation.status === "member"
      ? invitation.list.id
      : null;

  // ページと同じく、ほかの画面などで参加し終えていたら、そのままリストの内容（SC-07）を開く
  useEffect(() => {
    if (joinedListId !== null) router.replace(`/lists/${joinedListId}`);
  }, [joinedListId, router]);

  return (
    <JoinInvitation
      // 読み直して人数がいっぱいになっていたら、「参加する」を出さない形で作り直す
      key={invitation.status}
      token={token}
      invitation={invitation}
      displayName={displayName}
    />
  );
}
