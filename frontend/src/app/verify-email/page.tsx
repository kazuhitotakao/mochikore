import { AppLink } from "@/components/AppLink";
import { redirect } from "next/navigation";
import { EmailVerificationLink } from "@/features/auth/EmailVerificationLink";
import { ResendVerificationButton } from "@/features/auth/ResendVerificationButton";
import { VerificationWatcher } from "@/features/auth/VerificationWatcher";
import { invitePath } from "@/features/auth/nextPath";
import { optionalUser } from "@/features/auth/optionalUser";
import { requireUser } from "@/features/auth/requireUser";
import {
  readVerificationLink,
  type VerificationLink,
} from "@/features/auth/verificationLink";
import { ApiError } from "@/lib/api/errors";
import { serverApi } from "@/lib/api/server";

// SC-04 メール認証の案内・結果
export default async function VerifyEmailPage(
  props: PageProps<"/verify-email">,
) {
  const searchParams = await props.searchParams;
  const link = readVerificationLink(searchParams);

  // D-137：確認メールのリンクから開いた画面。ログインを求めず、自分のリストへも移らない。
  // 認証の結果と「元の画面に戻る」案内だけを出す（SC-04-6）
  if (link) {
    return (
      <main className="flex flex-col gap-6 py-8">
        <h1 className="text-2xl font-medium">メール認証</h1>
        <EmailVerificationLink
          link={link}
          otherAccountEmail={await otherAccountEmailOf(link)}
        />
      </main>
    );
  }

  // D-121・D-137：招待リンクから登録した人の招待は、会員登録の画面からこの URL で引き継ぐ
  const invite =
    invitePath(searchParams.invite) !== null
      ? (searchParams.invite as string)
      : null;
  const currentPath = invite
    ? `/verify-email?invite=${invite}`
    : "/verify-email";

  const user = await requireUser(currentPath);

  // D-137：待っている間に別のタブ・端末でリンクが開かれたら、VerificationWatcher が読み直してここへ来る
  if (user.email_verified_at) redirect(await pathAfterVerified(invite));

  return (
    <main className="flex flex-col gap-6 py-8">
      <h1 className="text-2xl font-medium">メールを確認してください</h1>

      <div className="flex flex-col gap-2">
        <p>
          送信先：<span className="font-medium">{user.email}</span>
        </p>
        <p>メールに届いたリンクを開いてください。リンクは60分間有効です。</p>
        <p>登録から7日以内に認証しないと、アカウントは削除されます。</p>
        {/* D-121：共同編集の招待リンクから登録した人には、認証の後の行き先を伝える */}
        {invite && <p>メール認証が済むと、招待されたリストへ進みます。</p>}
      </div>

      <VerificationWatcher />

      <ResendVerificationButton />

      <AppLink
        href="/account"
        prefetch={false}
        className="self-start text-link tap-target"
      >
        アカウント設定
      </AppLink>
    </main>
  );
}

/**
 * D-212：確認メールのリンクを開いたブラウザが、リンクの本人とは別のアカウントでログイン中なら、そのメールアドレス。
 * そのまま「ログインして始める」と、別のアカウントの一覧に「メール認証が完了しました。」が出てしまうため、
 * 画面でログインし直しを案内する。ログインしていない・同じアカウントのときは null（D-80：Cookie がなければ読まない）。
 * 本人の情報を読めなくても認証は止めず、今までどおりの表示にする
 */
async function otherAccountEmailOf(
  link: VerificationLink,
): Promise<string | null> {
  try {
    const user = await optionalUser();
    return user && String(user.id) !== link.id ? user.email : null;
  } catch {
    return null;
  }
}

/**
 * D-137：認証が済んだ後の行き先。招待リンクから登録した人は、その招待が今も使えれば招待の画面（SC-19）、
 * 止められた・期限が切れたときは自分のリスト一覧（SC-05）。どちらも「メール認証が完了しました。」を出す（D-121）。
 */
async function pathAfterVerified(invite: string | null): Promise<string> {
  const path = invitePath(invite);
  if (path) {
    try {
      await serverApi(`/invites/${invite}`);
      return `${path}?verified=1`;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }

  return "/lists?verified=1";
}
