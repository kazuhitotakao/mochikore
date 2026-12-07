import { AppLink } from "@/components/AppLink";
import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { Icon } from "@/components/Icon";
import { AccountSettings } from "@/features/auth/AccountSettings";
import { DeleteAccountDialog } from "@/features/auth/DeleteAccountDialog";
import { LogoutButton } from "@/features/auth/LogoutButton";
import { readAsUser, requireUser } from "@/features/auth/requireUser";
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
      {/* メール未認証ならSC-05を開いたときにSC-04へ移る（共通8） */}
      <PageTopRow
        back={<BackLink href={back ?? "/lists"} />}
        title="アカウント設定"
      />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        アカウント設定
      </h1>

      <AccountSettings
        // D-148：手元に残した画面を使い回して出したときは、裏で本人の情報と写真だけを読み直す
        renderId={crypto.randomUUID()}
        currentPath={currentPath}
        user={user}
        avatar={avatar}
      />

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
      <DeleteAccountDialog hasPublishedLists={user.has_public_lists === true} />
    </main>
  );
}
