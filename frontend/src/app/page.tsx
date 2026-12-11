import { AppLink } from "@/components/AppLink";
import { redirect } from "next/navigation";
import { getAuthToken } from "@/lib/api/authCookie";

export default async function Home() {
  // D-211：ログイン中（Cookie がある）なら、本人の情報（API-04）を待たずに自分のリスト一覧（SC-05）へ移す。
  // 開き先を一覧に変える（D-147）前にホーム画面へ追加した iPhone は、追加し直すまでトップから始まるため。
  // メール未認証（SC-04 へ）・期限切れ（SC-02 へ）は、移った先の一覧の読み込みが見分ける
  if (await getAuthToken()) redirect("/lists");

  return (
    <main className="flex flex-col gap-6 py-12">
      <h1 className="text-3xl font-bold text-brand-deep">もちこれ</h1>
      <p>
        用途ごとに持ち物・買い物のリストを作り、チェックして使えます。
        必要なら公開して、ほかの人にも見てもらえます。
      </p>
      {/* 画面の絵と同じく、2つのボタンは近づけて並べる */}
      <div className="flex flex-col gap-3">
        <AppLink href="/register" prefetch={false} className="btn-primary">
          新規会員登録
        </AppLink>
        <AppLink href="/login" prefetch={false} className="btn-outline">
          ログイン
        </AppLink>
      </div>
      <AppLink
        href="/public/lists"
        prefetch={false}
        className="self-start text-link tap-target"
      >
        公開リストを見る
      </AppLink>
      <AppLink
        href="/privacy"
        prefetch={false}
        className="self-start text-link tap-target"
      >
        プライバシーポリシー・お問い合わせ
      </AppLink>
    </main>
  );
}
