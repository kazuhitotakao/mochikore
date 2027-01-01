import type { Metadata } from "next";
import { AppLink } from "@/components/AppLink";
import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID } from "@/components/PageTopRow";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { fromPath, pathWithFrom, withFrom } from "@/lib/backPath";

export const metadata: Metadata = {
  title: "プライバシーポリシー・お問い合わせ | もちこれ",
  description:
    "もちこれで預かる情報と利用目的、利用するサービス、データの削除方法、お問い合わせ先をご案内します。",
};

// F-16・SC-16・D-45：ログインせず読める案内として、本人情報を取得せずに表示する
export default async function PrivacyPage(props: PageProps<"/privacy">) {
  const { from } = await props.searchParams;
  // 共通2：SC-03・SC-12から来たときはその画面へ、それ以外はSC-01へ戻る（利用者の指示）
  const back = fromPath(from, ["/register", "/account"]);
  // SC-03・SC-12から戻ったときも、「←」の戻り先を保つ
  const currentPath = pathWithFrom("/privacy", back);

  return (
    <main className="flex flex-col gap-10 py-8 text-base leading-8 sm:py-12">
      {/* 共通2・D-193（利用者の指示）：「←」の行はスクロールしても画面の上に残す。見出しの枠の中に置くと枠と一緒に
          流れるので、枠の外に出す。「もちこれ」の位置は今までと同じ（「←」の下16px）になるよう、下の余白を詰める */}
      <PinnedTopRow
        className="-mt-2 -mb-9 items-start py-2"
        back={<BackLink href={back ?? "/"} />}
        heading={{
          id: PAGE_HEADING_ID,
          title: "プライバシーポリシー・お問い合わせ",
        }}
      />
      <header className="flex flex-col gap-4 border-b border-line-soft pb-8">
        <p className="text-sm font-medium text-muted">もちこれ</p>
        <h1
          id={PAGE_HEADING_ID}
          className="text-2xl leading-snug font-medium text-balance"
        >
          プライバシーポリシー・お問い合わせ
        </h1>
        <p className="text-sm text-muted">
          最終更新日：<time dateTime="2027-01-02">2027年1月2日</time>
        </p>
        <p>もちこれでお預かりする情報と、その使い道・削除方法を案内します。</p>
      </header>

      {/* 目次から飛んだ先の見出し（scroll-mt-21）は、上に残る「←」の行（60px）の下に24px空けて止める（D-193） */}
      <nav
        aria-labelledby="contents-heading"
        className="rounded-2xl border border-line bg-sunken p-5"
      >
        <h2 id="contents-heading" className="text-sm font-bold">
          このページの内容
        </h2>
        <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm">
          <li>
            <a href="#information-heading" className="text-link tap-target">
              お預かりする情報と利用目的
            </a>
          </li>
          <li>
            <a href="#sharing-heading" className="text-link tap-target">
              リストの公開とコピー
            </a>
          </li>
          <li>
            <a href="#cookie-heading" className="text-link tap-target">
              Cookieと端末への保存
            </a>
          </li>
          <li>
            <a href="#services-heading" className="text-link tap-target">
              利用するサービス
            </a>
          </li>
          <li>
            <a href="#deletion-heading" className="text-link tap-target">
              情報の削除・確認・訂正
            </a>
          </li>
          <li>
            <a href="#contact-heading" className="text-link tap-target">
              お問い合わせ
            </a>
          </li>
        </ol>
      </nav>

      <section
        aria-labelledby="information-heading"
        className="flex flex-col gap-5"
      >
        <h2
          id="information-heading"
          className="scroll-mt-21 border-b border-line-soft pb-3 text-lg font-bold text-brand-deep"
        >
          1. お預かりする情報と利用目的
        </h2>
        <dl className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <dt className="font-bold">アカウントの情報</dt>
            <dd className="flex flex-col gap-2">
              <p>
                メールアドレス、パスワード、メール認証の状態などを、会員登録・ログイン・本人確認や、登録確認・パスワード再設定のメール送信に使います。
              </p>
              <p>
                表示名（ニックネーム）は、会員登録のときに入れていただき、共同編集で同じリストのメンバーと、招待リンクを開いた人に表示します。一般公開では、リストごとに表示名を公開するか選べます。
              </p>
              <p>
                写真は、アカウント設定で載せたときだけ保存し、本人と、共同編集で同じリストのメンバーに表示します。公開リストには表示しません。写真は端末の中で小さく作り直してから送るので、撮影場所などの情報は保存しません。
              </p>
              <p className="text-sm text-muted">
                パスワードは、元の文字列に戻せない形に変換して保存します。
              </p>
            </dd>
          </div>
          <div className="flex flex-col gap-2">
            <dt className="font-bold">リストと保存した項目</dt>
            <dd>
              リスト名・説明・カテゴリー・リストの設定、項目名・チェック状態・チェックした日時・並び順・グループ、お気に入り・保存したグループを保存し、リストの表示・編集・公開・コピーや再利用に使います。チェックした日時は項目ごとに最近の10回分を残し、前回からの日数、チェックの履歴、「くり返し使うリスト」での普段の間隔と、そろそろ必要な項目の表示に使います。
            </dd>
          </div>
          {/* D-309・D-310：送るもの・残すもの・日数を変えたら、ここと「4. 利用するサービス」も直す */}
          <div className="flex flex-col gap-2">
            <dt className="font-bold">写真の読み取り</dt>
            <dd className="flex flex-col gap-2">
              <p>
                写真からリストを作る・項目を追加するときは、選んだ範囲の写真を外部のAI（Anthropic社）へ送り、書いてある項目を読み取ります。使えるのは、運営者が許可した方だけです。
              </p>
              <p>
                写真と読み取った文字は、もちこれには保存しません。保存するのは、登録した項目だけです。
              </p>
              <p>
                使った日時・回数・費用と、登録したリストを記録し、使いすぎの防止と費用の確認に使います。記録は13か月で削除します。退会すると、誰の記録か分からないようにします。
              </p>
              <p className="text-sm text-muted">
                AIは読み間違えることがあります。写真と見比べてから登録してください。
              </p>
            </dd>
          </div>
          <div className="flex flex-col gap-2">
            <dt className="font-bold">ログインと安全な利用のための情報</dt>
            <dd>
              ログイン情報、ログイン日時・最終操作日時、IPアドレス、エラーに関する情報を、本人確認、不正利用の防止、障害の調査・対応に使います。
            </dd>
          </div>
          <div className="flex flex-col gap-2">
            <dt className="font-bold">通報とお問い合わせ</dt>
            <dd className="flex flex-col gap-2">
              <p>
                通報の対象リスト・理由・受付日時は、公開内容の確認と対応に使います。
              </p>
              <p>
                お問い合わせで受け取ったメールアドレスや本文は、ご連絡への返信と問題の確認・対応に使います。
              </p>
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="sharing-heading"
        className="flex flex-col gap-5"
      >
        <h2
          id="sharing-heading"
          className="scroll-mt-21 border-b border-line-soft pb-3 text-lg font-bold text-brand-deep"
        >
          2. リストの公開とコピー
        </h2>
        <div className="flex flex-col gap-2">
          <h3 className="font-bold">公開リストについて</h3>
          <p>公開したリストは、誰でも閲覧できます。</p>
          <p>元のリストを編集・削除しても、公開した時点の内容が残ります。</p>
          <p>公開リストは「自分の公開リスト」から削除できます。</p>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border border-line p-5">
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">公開される情報</h3>
            <p>リスト名・説明・カテゴリー・項目とメモ・グループ名と並び順</p>
            <p>
              表示名の公開を選んだリストには、現在の表示名が公開されます。表示名を変更すると、該当する公開リストにも反映されます。「自分の公開リスト」で表示名の公開を切り替えられます。
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="font-bold">公開されない情報</h3>
            <p>以下の情報は、公開リストに表示されません。</p>
            <ul className="list-disc pl-5">
              <li>作成者のメールアドレス</li>
              <li>作成者のプロフィール写真</li>
              <li>項目のチェック状態・チェックした日時</li>
            </ul>
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl border border-line p-5">
          <h3 className="font-bold">共同編集</h3>
          <p>
            招待リンクから参加したメンバーは、そのリストの項目・グループ・チェック状態と、チェックした人・日時を見て、一緒に編集できます。メンバーどうしに見えるのは表示名だけで、メールアドレスは見えません。共同編集中のリストは公開できません。
          </p>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl bg-sunken p-5">
          <h3 className="font-bold">コピーされたリストについて</h3>
          <p>
            公開リストを削除したり、退会したりしても、ほかの人が自分用にコピーしたリストは残ります。
          </p>
        </div>
      </section>

      <section aria-labelledby="cookie-heading" className="flex flex-col gap-5">
        <h2
          id="cookie-heading"
          className="scroll-mt-21 border-b border-line-soft pb-3 text-lg font-bold text-brand-deep"
        >
          3. Cookieと端末への保存
        </h2>
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">Cookie</h3>
          <p>
            ログイン状態を保つために、Cookie（ブラウザに情報を保存する仕組み）を使います。
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>有効期間は、ログインから最大1年です。</li>
            <li>ログアウト・退会時には削除します。</li>
          </ul>
          {/* D-220：閉じて開き直したときに移る先（lib/lastScreen.ts の mochikore_resume） */}
          <p>
            ホーム画面に追加したもちこれでは、閉じる前の画面から始められるよう、その画面のURLもCookieに保存します。次に開いたときに削除します（最長30日）。
          </p>
        </div>
        {/* D-296（利用者の指示）：端末のブラウザ（localStorage）に覚えるものを、実際に保存している内容に合わせて書く。
            覚えるものを足す・やめるときは、ここも直す（frontend/CLAUDE.md の「localStorage に覚えてよいもの」と同じ並び） */}
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">端末に保存する設定</h3>
          <p>
            次に開いたときも同じ表示で使えるよう、次の設定をお使いの端末のブラウザに保存します。
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>文字の大きさ</li>
            <li>たたんだグループ・リスト</li>
            <li>まとめ表示の表示方法と、上下の比率</li>
            <li>「テキストでコピー」で前回選んだ形式</li>
            <li>リスト一覧で、公開リストの入口を画面の下に表示していたか</li>
            <li>
              リストの上に出す「買い足し候補」「そろそろやること」の行を、見送ったことと、表示するかどうか
            </li>
            <li>
              ホーム画面に追加したもちこれで、最後に開いていた画面とスクロールの位置
            </li>
          </ul>
          <p>
            保存するのは、設定の内容と、リスト・グループ・項目を見分ける番号、日時などです。設定には、リストや項目の名前を入れません。サーバーへは送らず、ほかの端末や共同編集のメンバーには伝わりません。
          </p>
          {/* D-303：まだ送っていないチェック（lib/unsentChecksMemory.ts）。設定と違い、送れたら消す */}
          <p>
            通信できなくて送れなかったチェックも、次に開いたときに送れるよう、同じ所に保存します。保存するのは、リスト・グループ・項目を見分ける番号と、付けたか外したか、日時だけです。送れたとき・ログアウトしたときに削除し、24時間を過ぎた分は送らずに削除します。
          </p>
          <p className="text-sm text-muted">
            ログアウトしても、文字の大きさなどの設定は端末に残ります。消したいときは、ブラウザのデータを削除してください。
          </p>
        </div>
        {/* D-304：開いたリストの中身（lib/offlineContents.ts）。覚えるもの・件数・日数を変えたら、ここも直す */}
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">端末に保存するリストの内容</h3>
          <p>
            通信できないときも前に開いたリストを見られるよう、開いたリストの内容をお使いの端末のブラウザに保存します。
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>リスト・グループ・項目の名前、メモ、カテゴリー</li>
            <li>チェックの状態と日時</li>
            <li>共同編集のメンバーの表示名</li>
          </ul>
          <p>
            写真・メールアドレス・招待リンク・限定公開のリンクは保存しません。サーバーへは送らず、ほかの端末や共同編集のメンバーには伝わりません。
          </p>
          <p>
            残すのは最近開いた30件までです。30日開いていないリストは、次にほかのリストを開いたときに削除します。ログアウトしたときと、ログインの画面を開いたときに、すべて削除します。
          </p>
        </div>
      </section>

      <section
        aria-labelledby="services-heading"
        className="flex flex-col gap-5"
      >
        <h2
          id="services-heading"
          className="scroll-mt-21 border-b border-line-soft pb-3 text-lg font-bold text-brand-deep"
        >
          4. 利用するサービス
        </h2>
        <p>本サービスの公開・運用には、次のサービスの利用を予定しています。</p>
        <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border border-line px-5">
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Vercel</h3>
            <p>画面の配信</p>
          </li>
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Railway</h3>
            <p>サーバーの運用とデータの保存</p>
          </li>
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Cloudflare</h3>
            <p>データの控え（暗号化したもの）の保存</p>
          </li>
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Pusher</h3>
            <p>
              共同編集で、ほかのメンバーへ変更があったことを知らせる合図の配信（リストの中身は送りません）
            </p>
          </li>
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Brevo</h3>
            <p>登録確認・パスワード再設定などのメール送信</p>
          </li>
          <li className="flex flex-col gap-1 py-4">
            <h3 className="font-bold">Anthropic</h3>
            <p>写真から項目を読み取るAI（Claude）</p>
            <p>
              送るのは、選んだ範囲の写真だけです。撮影場所やアカウントの情報は送りません。
            </p>
            <p>
              送った写真と読み取った結果は、Anthropic社に最長30日残ります。規約違反の疑いがあるものや、法律で必要なものは、さらに長く残ることがあります。AIの学習には使われません。
            </p>
          </li>
        </ul>
      </section>

      <section
        aria-labelledby="deletion-heading"
        className="flex flex-col gap-5"
      >
        <h2
          id="deletion-heading"
          className="scroll-mt-21 border-b border-line-soft pb-3 text-lg font-bold text-brand-deep"
        >
          5. 情報の削除・確認・訂正
        </h2>
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">退会の方法</h3>
          <p>
            <AppLink
              href={withFrom("/account", currentPath)}
              prefetch={false}
              className="text-link tap-target"
            >
              アカウント設定
            </AppLink>
            の「アカウントを削除」から、現在のパスワードを確認して退会できます。メール認証が済んでいなくても退会できます。
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">退会すると削除される情報</h3>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              本人のリスト（コピーして保存したものを含む。共同編集のメンバーも使えなくなります）
            </li>
            <li>項目・チェック状態・チェックした日時・グループ</li>
            <li>お気に入り・保存したグループ</li>
            <li>ログイン情報・パスワード再設定の情報</li>
          </ul>
          <p className="text-sm text-muted">
            メンバーとして参加していたリストからは外れ、足した項目はそのリストに残ります。
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-bold">退会時の取り扱い</h3>
          <p>
            退会時に、公開リストをすべて残すか、すべて削除するかを選択できます。
          </p>
          <p>
            残す場合は、退会後も同じURLで誰でも閲覧できます。表示名は公開されなくなります。
          </p>
        </div>
        {/* D-260：リストの削除を「元に戻す」ために、次の日の0時の整理まで残す */}
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">削除したリスト</h3>
          <p>
            削除したリストは、元に戻せるよう次の日の0時ごろまで残し、その後に削除します。
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">データの控え</h3>
          <p>
            障害に備えて、毎日1回、保存しているデータ全体の控えを暗号化して保管し、障害からの復旧にだけ使います。退会・削除した情報も、控えからは6日を過ぎると自動で削除されます。削除の処理が1日ほど遅れる場合があります。
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-bold">ログインできない場合・情報の確認や訂正</h3>
          <p>
            ログインできない場合や、情報の確認・訂正・削除を希望する場合は、下記のお問い合わせ先へご連絡ください。ご本人確認をお願いする場合があります。
          </p>
        </div>
      </section>

      <section
        aria-labelledby="contact-heading"
        className="flex flex-col gap-4 rounded-2xl border border-line bg-sunken p-5"
      >
        <h2
          id="contact-heading"
          className="scroll-mt-21 text-lg font-bold text-brand-deep"
        >
          6. お問い合わせ
        </h2>
        <p>もちこれへのお問い合わせは、メールで受け付けています。</p>
        <a
          href="mailto:simasyamu@gmail.com"
          className="self-start break-all font-medium text-link tap-target"
        >
          simasyamu@gmail.com
        </a>
      </section>

      <nav
        aria-label="ページ移動"
        className="flex flex-wrap gap-x-6 gap-y-3 border-t border-line-soft pt-6 text-sm"
      >
        <AppLink href="/" prefetch={false} className="text-link tap-target">
          トップへ戻る
        </AppLink>
        <AppLink
          href={withFrom("/register", currentPath)}
          prefetch={false}
          className="text-link tap-target"
        >
          新規会員登録
        </AppLink>
      </nav>
    </main>
  );
}
