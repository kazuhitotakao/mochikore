import { redirect } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { EmailChangeInput } from "@/features/auth/EmailChangeInput";
import { requireUser } from "@/features/auth/requireUser";
import { fromPath, pathWithFrom } from "@/lib/backPath";

// SC-17 メールアドレスの変更。SC-12のリンクから開き、送った後はSC-13へ進む（D-108）
export default async function EmailChangeInputPage(
  props: PageProps<"/account/email/change">,
) {
  const { from } = await props.searchParams;
  // 共通2：SC-12へ戻る。SC-12の「←」の戻り先（SC-16から開いたときなど）も保つ
  const back = fromPath(from, ["/account"]);
  const currentPath = pathWithFrom("/account/email/change", back);
  const user = await requireUser(currentPath);
  // API-27はメール認証済みの本人だけ使えるので、未認証ならSC-04へ（共通8）
  if (!user.email_verified_at) redirect("/verify-email");

  return (
    <main className="flex flex-col gap-6 py-8">
      <PageTopRow
        back={<BackLink href={back ?? "/account"} />}
        title="メールアドレスの変更"
      />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        メールアドレスの変更
      </h1>
      <EmailChangeInput
        // D-148：手元に残した画面を使い回して出したときは、裏で本人の情報だけを読み直す
        renderId={crypto.randomUUID()}
        user={user}
      />
    </main>
  );
}
