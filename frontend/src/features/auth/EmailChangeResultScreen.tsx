"use client";

import { useRouter } from "next/navigation";
import { type ComponentProps, useEffect } from "react";
import { clientApi } from "@/lib/api/client";
import { useReusedValue } from "@/lib/pageReuse";
import type { User } from "@/types/api";
import { EmailChangeResult } from "./EmailChangeResult";
import { useReusedReadFailure } from "./useReusedReadFailure";

type Props = Omit<
  ComponentProps<typeof EmailChangeResult>,
  "currentEmail" | "pendingEmail"
> & {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  user: User;
};

/**
 * SC-13 確認メールの案内。D-148：使い回して出したときは、裏で本人の情報（API-04）だけを読み直す
 * （画面ごとの読み直しは、手元に残したアカウント設定（SC-12）なども捨ててしまうため）
 */
export function EmailChangeResultScreen({
  renderId,
  user: initialUser,
  hasLink,
  ...resultProps
}: Props) {
  const router = useRouter();
  const handleFailure = useReusedReadFailure();
  const user = useReusedValue(
    renderId,
    // SC-17 と同じ本人の情報（API-04）なので、最後に分かっている内容を共有する
    "/me",
    initialUser,
    () => clientApi<User>("/me"),
    handleFailure,
  );
  // ページと同じ移り先。未認証なら SC-04（共通8）、確認中の変更がなくリンクからでもなければ SC-12
  const leaveTo = !user.email_verified_at
    ? "/verify-email"
    : !hasLink && !user.pending_email
      ? "/account"
      : null;

  useEffect(() => {
    if (leaveTo) router.replace(leaveTo);
  }, [leaveTo, router]);

  return (
    <EmailChangeResult
      currentEmail={user.email}
      pendingEmail={user.pending_email}
      hasLink={hasLink}
      {...resultProps}
    />
  );
}
