"use client";

import type { ReactNode } from "react";
import { AppLink } from "@/components/AppLink";
import { clientApi } from "@/lib/api/client";
import { withFrom } from "@/lib/backPath";
import { useReusedValue } from "@/lib/pageReuse";
import type { MyAvatar, User } from "@/types/api";
import { AvatarSetting } from "./AvatarSetting";
import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { DisplayNameSetting } from "./DisplayNameSetting";
import { PendingEmailStatus } from "./PendingEmailStatus";
import { SETTING_ACTION, SettingRow } from "./SettingRow";
import { useReusedReadFailure } from "./useReusedReadFailure";

type Account = {
  user: User;
  // D-128：写真はメール認証が済んでから読める。未認証の人では undefined にして写真の行を出さない
  avatar: MyAvatar["avatar"] | undefined;
};

type Props = Account & {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  // この画面のパス。SC-17・SC-14 から「←」で戻るときの戻り先にする
  currentPath: string;
  // 枠と「アカウントを削除」の間に置く、ページの部品（ポリシー・ホーム画面に追加・ログアウト）
  children?: ReactNode;
};

/**
 * SC-12 アカウント設定の、本人の設定の枠（メールアドレス・表示名・写真・パスワード）。
 * D-148：使い回して出したときは、裏で本人の情報（API-04）と写真（API-70）だけを読み直す
 * （画面ごとの読み直しは、手元に残した自分のリスト一覧（SC-05）なども捨ててしまうため）
 */
export function AccountSettings({
  renderId,
  currentPath,
  user: initialUser,
  avatar: initialAvatar,
  children,
}: Props) {
  const handleFailure = useReusedReadFailure();
  const { user, avatar } = useReusedValue<Account>(
    renderId,
    "SC-12",
    { user: initialUser, avatar: initialAvatar },
    async () => {
      // ページと同じく、本人の確認を待たずに写真も読み始める
      const [userRead, avatarRead] = await Promise.allSettled([
        clientApi<User>("/me"),
        clientApi<MyAvatar>("/me/avatar"),
      ]);
      if (userRead.status === "rejected") throw userRead.reason;
      const freshUser = userRead.value;
      // 未認証の人では写真を読めない（SC-04 へ移る失敗になる）ので、結果を捨てて写真の行を出さない
      if (!freshUser.email_verified_at) {
        return { user: freshUser, avatar: undefined };
      }
      if (avatarRead.status === "rejected") throw avatarRead.reason;
      return { user: freshUser, avatar: avatarRead.value.avatar };
    },
    handleFailure,
  );

  // D-73：本人の設定は1つの枠にまとめ、行ごとに今の内容と右の「変更」を並べる
  return (
    <>
      <div className="card divide-y divide-line-soft">
        <SettingRow
          title="メールアドレス"
          value={<p className="break-all">{user.email}</p>}
          action={
            // SC-12-4：入力はSC-17で行い、この画面はほかの設定と同じく入口だけにする（D-108）
            user.email_verified_at && (
              <AppLink
                href={withFrom("/account/email/change", currentPath)}
                prefetch={false}
                aria-label="メールアドレスを変更"
                className={SETTING_ACTION}
              >
                変更
              </AppLink>
            )
          }
        >
          {/* 取り消した後の案内を残すため、確認中がなくても置いておく（D-107） */}
          <PendingEmailStatus pendingEmail={user.pending_email} />
          {user.email_verified_at && user.pending_email && (
            <AppLink
              href="/account/email"
              prefetch={false}
              className="mt-1 self-start btn-outline btn-sm tap-target"
            >
              確認メールの案内を開く
            </AppLink>
          )}
        </SettingRow>

        {/* SC-12-10・D-119：共同編集のメンバーに見せる表示名。リストを使えるメール認証済みの人にだけ出す */}
        {user.email_verified_at && (
          <DisplayNameSetting displayName={user.display_name} />
        )}

        {/* SC-12-12・D-128：写真。表示名と同じく、メール認証済みの人にだけ出す（API-70 もメール認証が要る） */}
        {avatar !== undefined && <AvatarSetting avatar={avatar} />}

        {/* SC-12-5・F-13：ログイン中の専用の変更機能は作らず、再設定メールで変える。
          説明の文は置かない（「変更」で開く再設定メールの画面（SC-14）で分かるため、利用者の指示） */}
        <SettingRow
          title="パスワード"
          action={
            <AppLink
              href={withFrom("/forgot-password", currentPath)}
              aria-label="パスワードを変更"
              className={SETTING_ACTION}
            >
              変更
            </AppLink>
          }
        />
      </div>
      {children}
      {/* SC-12-7・D-196：退会で公開リストの扱いを選ぶかは、読み直した本人の情報で決める
        （使い回した画面の古い情報では、公開した後・削除した後の状態とずれるため、D-148） */}
      <DeleteAccountDialog hasPublishedLists={user.has_public_lists === true} />
    </>
  );
}
