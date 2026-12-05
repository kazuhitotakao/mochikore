"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { clientApi } from "@/lib/api/client";
import { useReusedValue } from "@/lib/pageReuse";
import type { User } from "@/types/api";
import { EmailChangeForm } from "./EmailChangeForm";
import { useReusedReadFailure } from "./useReusedReadFailure";

type Props = {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  user: User;
};

/**
 * SC-17 メールアドレスの変更の、今のアドレス・確認中の変更先と入力欄。
 * D-148：使い回して出したときは、裏で本人の情報（API-04）だけを読み直す
 * （画面ごとの読み直しは、手元に残したアカウント設定（SC-12）なども捨ててしまうため）
 */
export function EmailChangeInput({ renderId, user: initialUser }: Props) {
  const router = useRouter();
  const handleFailure = useReusedReadFailure();
  const user = useReusedValue(
    renderId,
    // SC-13 と同じ本人の情報（API-04）なので、最後に分かっている内容を共有する
    "/me",
    initialUser,
    () => clientApi<User>("/me"),
    handleFailure,
  );
  const verified = Boolean(user.email_verified_at);

  // ページと同じく、API-27 はメール認証済みの本人だけ使えるので、未認証なら SC-04 へ（共通8）
  useEffect(() => {
    if (!verified) router.replace("/verify-email");
  }, [verified, router]);

  return (
    <>
      <div className="flex flex-col gap-1">
        {/* SC-12の表示から離れても、今のアドレスと別のものを入れやすくする */}
        <p className="break-all">現在：{user.email}</p>
        {/* API-27は確認中の変更先を置き換え、前の確認リンクを無効にする（D-72） */}
        {user.pending_email && (
          <p className="card-sunken mt-2 px-4 py-3 text-sm break-all text-muted">
            確認中：{user.pending_email}（別のアドレスを送ると置き換わります）
          </p>
        )}
      </div>

      <p className="text-sm">
        新しいアドレスに届くリンクで変更を確定します。確定するまでは、現在のアドレスを使います。
      </p>
      <EmailChangeForm currentEmail={user.email} />
    </>
  );
}
