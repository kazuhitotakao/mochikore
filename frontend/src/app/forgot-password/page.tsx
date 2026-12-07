import { AppLink } from "@/components/AppLink";
import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { ForgotPasswordForm } from "@/features/auth/ForgotPasswordForm";
import { fromPath } from "@/lib/backPath";

// SC-14 再設定メールを送る。ログインしていてもいなくても使える（SC-12からも来る）
export default async function ForgotPasswordPage(
  props: PageProps<"/forgot-password">,
) {
  const { from } = await props.searchParams;
  // 共通2：SC-02・SC-03・SC-12から来たときはその画面へ、それ以外はSC-02へ戻る（利用者の指示）
  const back = fromPath(from, ["/login", "/register", "/account"]) ?? "/login";

  return (
    <main className="flex flex-col gap-6 py-8">
      <PageTopRow back={<BackLink href={back} />} title="パスワードの再設定" />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        パスワードの再設定
      </h1>

      <ForgotPasswordForm />

      <AppLink href="/login" className="self-start text-link tap-target">
        ログイン画面へ戻る
      </AppLink>
    </main>
  );
}
