import { AppLink } from "@/components/AppLink";
import { ForgetOfflineContents } from "@/components/ForgetOfflineContents";
import { Icon } from "@/components/Icon";
import { LastScreenFallback } from "@/components/LastScreenFallback";
import { getAuthToken } from "@/lib/api/authCookie";

// 02_画面配置 共通9：存在しないURLと、読み込みで404になったときの表示。
// 止めたリンク（D-114）や削除・非公開のリストから来た人も、次に行ける所へ進めるようにする
export default async function NotFound() {
  // D-214：ログイン中かは Cookie があるかだけで見分け、本人の情報（API-04）を読まない。
  // この画面はどのページを描くときにも一緒に作られ、読むとページを開くたびに Laravel へ1回余分に送るため。
  // 期限切れの Cookie でも「自分のリストへ」が出て、押すとログイン（SC-02）へ移る
  const loggedIn = Boolean(await getAuthToken());

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 py-12 text-center">
      {/* D-182：開き直して戻した画面がなくなっていたときは、自分のリスト一覧へ移る */}
      <LastScreenFallback />
      <ForgetOfflineContents target="screen" />
      <span className="flex size-20 items-center justify-center rounded-full bg-brand-soft text-brand">
        <Icon name="missing" className="size-10" />
      </span>
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-medium">ページが見つかりません</h1>
        <p className="text-muted">
          リストが削除・非公開になったか、リンクが止められた可能性があります。
          {/* 理由と、利用者が確かめることを分けて読めるよう、文ごとに改行する（利用者の指示） */}
          <br />
          URLが正しいかも確かめてください。
        </p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-3">
        {loggedIn ? (
          <AppLink href="/lists" prefetch={false} className="btn-primary">
            自分のリストへ
          </AppLink>
        ) : (
          <AppLink href="/" prefetch={false} className="btn-primary">
            トップへ
          </AppLink>
        )}
        <AppLink href="/public/lists" prefetch={false} className="btn-outline">
          公開リストを見る
        </AppLink>
      </div>
    </main>
  );
}
