import { AppLink } from "@/components/AppLink";
import { RefreshWhenReused } from "@/components/RefreshWhenReused";
import { BackLink } from "@/components/BackLink";
import { Icon } from "@/components/Icon";
import { AvatarSetting } from "@/features/auth/AvatarSetting";
import { DeleteAccountDialog } from "@/features/auth/DeleteAccountDialog";
import { DisplayNameSetting } from "@/features/auth/DisplayNameSetting";
import { LogoutButton } from "@/features/auth/LogoutButton";
import { PendingEmailStatus } from "@/features/auth/PendingEmailStatus";
import { readAsUser, requireUser } from "@/features/auth/requireUser";
import { SETTING_ACTION, SettingRow } from "@/features/auth/SettingRow";
import { fromPath, pathWithFrom, withFrom } from "@/lib/backPath";
import type { MyAvatar } from "@/types/api";

// SC-12 アカウント設定
export default async function AccountPage(props: PageProps<"/account">) {
  const { from } = await props.searchParams;
  // 共通2：SC-16から開いたときはSC-16へ戻る。それ以外はSC-05へ（利用者の指示）
  const back = fromPath(from, ["/privacy"]);
  // ログインし直した後・SC-14・SC-16・SC-17から戻った後も、「←」の戻り先を保つ
  const currentPath = pathWithFrom("/account", back);
  // 本人の確認（API-04）を待ってから写真（API-70）を読むと、Laravel への往復が2回分かかるので、同時に始める
  const [userRead, avatarRead] = await Promise.allSettled([
    requireUser(currentPath),
    readAsUser<MyAvatar>("/me/avatar", currentPath),
  ]);
  // 同時に失敗しても、本人確認（ログイン画面へ移るなど）を先に扱う
  if (userRead.status === "rejected") throw userRead.reason;
  const user = userRead.value;
  // D-128：写真はメール認証が済んでから読める。未認証の人では写真の読み込みが SC-04 へ移る失敗になるので、
  // 結果を捨てて写真の行を出さない（失敗を投げ直さなければ移らない）
  let avatar: MyAvatar["avatar"] | undefined;
  if (user.email_verified_at) {
    if (avatarRead.status === "rejected") throw avatarRead.reason;
    avatar = avatarRead.value.avatar;
  }

  return (
    <main className="flex flex-col gap-5 py-8">
      {/* D-148：手元に残した画面を使い回して出したときは、裏で読み直す */}
      <RefreshWhenReused renderId={crypto.randomUUID()} />
      {/* メール未認証ならSC-05を開いたときにSC-04へ移る（共通8） */}
      <BackLink href={back ?? "/lists"} />
      <h1 className="text-2xl font-medium">アカウント設定</h1>

      {/* D-73：本人の設定は1つの枠にまとめ、行ごとに今の内容と右の「変更」を並べる */}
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
              className="mt-1 self-start text-sm text-link tap-target"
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

      <AppLink
        href={withFrom("/privacy", currentPath)}
        prefetch={false}
        className="card flex min-h-13 items-center justify-between gap-2 px-4 py-3 press hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {/* 幅の狭いスマホで折り返すときも、言葉の途中ではなく「・」の後で分ける */}
        <span>
          <span className="whitespace-nowrap">プライバシーポリシー・</span>
          <wbr />
          <span className="whitespace-nowrap">お問い合わせ</span>
        </span>
        {/* 下向きの矢印を右へ回し、別の画面へ進む行だと分かるようにする */}
        <Icon name="chevron" className="size-5 -rotate-90 text-muted" />
      </AppLink>

      {/* SC-12-9・D-115：iPhone は自動で案内が出ないので、追加の仕方をここに書く。
          どの機種も「ホーム画面に追加」という名前のメニューを選ぶので、機種ごとの手順は書かず、
          その名前だけを伝える（利用者の指示）。
          ホーム画面から開いているとき（standalone）は追加済みなので出さない。保存するものはない */}
      <section className="card-sunken flex flex-col gap-2 px-4 py-4 [@media(display-mode:standalone)]:hidden">
        <h2 className="font-bold">ホーム画面に追加</h2>
        <p>
          ブラウザのメニューから「ホーム画面に追加」を選ぶと、アプリのように開けます。
        </p>
        {/* iPhone はホーム画面から開いた分とブラウザでログインの記録が別になる。機種を限らない書き方で伝える */}
        <p className="text-sm text-muted">
          ホーム画面から開いたときは、もう一度ログインが必要な場合があります。
        </p>
      </section>

      <LogoutButton />
      <DeleteAccountDialog />
    </main>
  );
}
