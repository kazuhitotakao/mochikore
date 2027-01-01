type AllowedRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  // Laravel の /api より後ろのパス（例：/^\/lists\/\d+$/）
  path: RegExp;
  // Laravel の返事を待つ長さ（ミリ秒）。省略すると、ほかのAPIと同じ10秒（forward.ts）
  timeoutMs?: number;
};

// テスト40：共通の窓口（/api/[...path]）から Laravel へ通してよいAPIだけを並べる。
// Laravel側でAPIを作るたびに、ここへ追加する。
// 会員登録・ログイン・ログアウト・本人情報・パスワードの保存（API-21）はトークンを扱うので、
// 専用の Route Handler にある
export const ALLOWED_ROUTES: readonly AllowedRoute[] = [
  // API-15・16。画面を開くときは Server Component から読み、使い回した SC-10・SC-11 を読み直すときだけここを通す（D-148）
  { method: "GET", path: /^\/public\/lists$/ },
  { method: "GET", path: /^\/public\/lists\/\d+$/ },
  { method: "POST", path: /^\/public\/lists\/\d+\/reports$/ },
  { method: "POST", path: /^\/public\/lists\/\d+\/copy$/ },
  // API-84・85：公開リストにいいねする・取り消す（D-203）
  { method: "PUT", path: /^\/public\/lists\/\d+\/like$/ },
  { method: "DELETE", path: /^\/public\/lists\/\d+\/like$/ },
  // API-20：登録の有無にかかわらず、正しい入力なら204
  { method: "POST", path: /^\/forgot-password$/ },
  // API-23：リンクの値の正しさ（署名・期限・本人）は Laravel が確かめ、不正なら422 link_invalid を返す
  { method: "GET", path: /^\/email\/verify\/[^/]+\/[^/]+$/ },
  // API-24
  { method: "POST", path: /^\/email\/verification-notification$/ },
  // API-27・28：確認リンクはクエリで渡し、更新系のOrigin確認を共通の窓口で行う
  { method: "POST", path: /^\/me\/email-change$/ },
  { method: "POST", path: /^\/me\/email-change\/confirm$/ },
  // API-43：確認中の変更を取り消す（D-107）
  { method: "DELETE", path: /^\/me\/email-change$/ },
  // API-06。内容（API-07）・カテゴリー（API-18）の読み取りは Server Component から送る
  { method: "POST", path: /^\/lists$/ },
  // API-05：持ち物のコピー・移動の移し先を選ぶとき、画面を開いた後に読む（D-118）。画面を開くときは Server Component から
  { method: "GET", path: /^\/lists$/ },
  // API-07：共同編集で、ほかのメンバーの変更が届いたときに画面を開いたまま読み直す（D-119・F-35）。
  // 使い回したリストの内容（SC-07）・リストの編集（SC-06）を読み直すときも使う（D-148）。画面を開くときは Server Component から読む
  { method: "GET", path: /^\/lists\/\d+$/ },
  // API-63：共同編集のリストのチャンネルを聞くための認可（D-119・F-35）
  { method: "POST", path: /^\/realtime\/auth$/ },
  // API-08・09
  { method: "PATCH", path: /^\/lists\/\d+$/ },
  { method: "DELETE", path: /^\/lists\/\d+$/ },
  // API-92・D-260：削除したリストを戻す（次の日の0時の整理まで）
  { method: "POST", path: /^\/lists\/\d+\/restore$/ },
  // API-14・73・81・82：元のリストと一般公開の内容は別に扱う（D-136・D-196）
  { method: "POST", path: /^\/lists\/\d+\/public-content$/ },
  { method: "PUT", path: /^\/lists\/\d+\/public-content$/ },
  { method: "GET", path: /^\/me\/public-lists$/ },
  { method: "PATCH", path: /^\/me\/public-lists\/\d+\/display-name$/ },
  // API-94〜96・D-82：公開リストのタグ（おすすめ・入力の候補・公開した後の置き換え）
  { method: "GET", path: /^\/tags\/suggestions$/ },
  { method: "GET", path: /^\/tags$/ },
  { method: "PUT", path: /^\/me\/public-lists\/\d+\/tags$/ },
  { method: "DELETE", path: /^\/me\/public-lists\/\d+$/ },
  // API-46・47：限定公開のリンクを作る・止める（D-114）
  { method: "POST", path: /^\/lists\/\d+\/share-link$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/share-link$/ },
  // API-55：共同編集のメンバーに見せる表示名を変える（D-119）
  { method: "PATCH", path: /^\/me$/ },
  // API-77・78・D-170：自分のリスト一覧の並び順を変える・自分で並べた順を保存する
  { method: "PUT", path: /^\/me\/list-sort$/ },
  { method: "PUT", path: /^\/me\/list-order$/ },
  // API-79・80・D-171：まとめ表示のカードの並び順を変える・手動で並べた順を保存する
  { method: "PUT", path: /^\/me\/combined-view-sort$/ },
  { method: "PUT", path: /^\/me\/combined-view-order$/ },
  // API-70〜72・D-128：写真を読む・載せる・削除する。画面を開くときは Server Component から読み、
  // 使い回したアカウント設定（SC-12）を読み直すときだけここを通す（D-148）
  { method: "GET", path: /^\/me\/avatar$/ },
  { method: "PUT", path: /^\/me\/avatar$/ },
  { method: "DELETE", path: /^\/me\/avatar$/ },
  // API-56・57：共同編集の招待リンクを作る・止める（D-119）
  { method: "POST", path: /^\/lists\/\d+\/invite-link$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/invite-link$/ },
  // API-58〜60：メンバーの一覧・所有者が外す・自分で抜ける（D-119）
  { method: "GET", path: /^\/lists\/\d+\/members$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/members\/\d+$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/membership$/ },
  // API-93・D-260：抜けたリストに戻る（次の日の0時の整理まで）
  { method: "POST", path: /^\/lists\/\d+\/membership\/restore$/ },
  // API-61・62：招待の内容を読む・招待リンクから参加する（D-119）。SC-19 を開くときは Server Component から読み、
  // 使い回した SC-19 を読み直すときだけ API-61 をここに通す（D-148）
  { method: "GET", path: /^\/invites\/[A-Za-z0-9]{32}$/ },
  { method: "POST", path: /^\/invites\/[A-Za-z0-9]{32}\/join$/ },
  // API-50：自分のリストを複製する（D-116）
  { method: "POST", path: /^\/lists\/\d+\/duplicate$/ },
  // API-86・87・D-218：自分の一覧でリストをピン留めする・外す
  { method: "PUT", path: /^\/lists\/\d+\/pin$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/pin$/ },
  // API-88・89・D-238：自分の一覧からリストを非表示にする・一覧に戻す
  { method: "PUT", path: /^\/lists\/\d+\/hidden$/ },
  { method: "DELETE", path: /^\/lists\/\d+\/hidden$/ },
  // API-48・49：限定公開のリンクのリストを読む・自分用にコピーする。SC-18 を開くときは Server Component から読み、
  // 使い回した SC-18 を読み直すときだけ API-48 をここに通す（D-148）
  { method: "GET", path: /^\/shared\/lists\/[A-Za-z0-9]{32}$/ },
  { method: "POST", path: /^\/shared\/lists\/[A-Za-z0-9]{32}\/copy$/ },
  // API-53・54：公開リスト・限定公開のリストから、選んだ持ち物を自分のリストへ取り込む（D-118）
  { method: "POST", path: /^\/public\/lists\/\d+\/items\/import$/ },
  {
    method: "POST",
    path: /^\/shared\/lists\/[A-Za-z0-9]{32}\/items\/import$/,
  },
  // API-99・D-305：写真に書いてある項目を読み取る。外部のAIの答え（45秒まで）を待つので、この1つだけ長く待つ（08_認証と構成）
  { method: "POST", path: /^\/ai\/list-photos$/, timeoutMs: 55_000 },
  // API-100・D-308：写真から読み取って選んだ項目で、新しいリストを作る
  { method: "POST", path: /^\/lists\/with-items$/ },
  // API-101・D-307：写真から読み取って選んだ項目を、今あるリストへ足す
  { method: "POST", path: /^\/lists\/\d+\/items\/from-photo$/ },
  // API-13
  { method: "POST", path: /^\/lists\/\d+\/reset-checks$/ },
  // API-10
  { method: "POST", path: /^\/lists\/\d+\/items$/ },
  // API-29。SC-08 も一括追加（API-34）の前に最新の grouping_revision を読む
  { method: "GET", path: /^\/lists\/\d+\/grouping$/ },
  // API-30
  { method: "PUT", path: /^\/lists\/\d+\/grouping$/ },
  // API-34
  { method: "POST", path: /^\/lists\/\d+\/items\/bulk$/ },
  // API-74・D-161：貼り付けた文からまとめて追加
  { method: "POST", path: /^\/lists\/\d+\/items\/paste$/ },
  // API-19
  { method: "PATCH", path: /^\/lists\/\d+\/items\/order$/ },
  // API-36
  { method: "PATCH", path: /^\/lists\/\d+\/groups\/order$/ },
  // API-37
  { method: "PATCH", path: /^\/lists\/\d+\/items\/checks$/ },
  // API-42：持ち物0件のグループのチェック保存
  { method: "PATCH", path: /^\/groups\/\d+\/check$/ },
  // API-44：SC-07でのグループ名の変更（D-109）
  { method: "PATCH", path: /^\/groups\/\d+$/ },
  // API-98：グループの中の隠した項目をまとめて再表示する（D-294）
  { method: "POST", path: /^\/groups\/\d+\/unhide-items$/ },
  // API-38
  { method: "POST", path: /^\/lists\/\d+\/items\/bulk-delete$/ },
  // API-51・52：選んだ持ち物を別のリストへコピー・移動する（D-118）
  { method: "POST", path: /^\/lists\/\d+\/items\/(copy|move)$/ },
  // API-11・12
  { method: "PATCH", path: /^\/items\/\d+$/ },
  { method: "DELETE", path: /^\/items\/\d+$/ },
  // API-25：削除した項目を戻す。削除した直後の通知の「元に戻す」だけで使う（D-255）
  { method: "POST", path: /^\/items\/\d+\/restore$/ },
  // API-91：項目のチェックの履歴（D-249・D-264）。読むだけ
  { method: "GET", path: /^\/items\/\d+\/check-history$/ },
  // API-97：チェックの履歴を1件消す（D-283）
  { method: "DELETE", path: /^\/items\/\d+\/check-history\/\d+$/ },
  // API-31・32・33。API-31 の category_id はクエリで送る（Laravel が確かめる）
  { method: "GET", path: /^\/saved-items$/ },
  { method: "POST", path: /^\/saved-items$/ },
  { method: "DELETE", path: /^\/saved-items\/\d+$/ },
  // API-39・40・41。API-39 の category_id はクエリで送る（Laravel が確かめる）
  { method: "GET", path: /^\/saved-groups$/ },
  { method: "POST", path: /^\/saved-groups$/ },
  { method: "DELETE", path: /^\/saved-groups\/\d+$/ },
  // API-65〜69：まとめ表示（D-124）。本人だけのもので、中身は API-07 などリストのAPIで扱う
  { method: "GET", path: /^\/combined-views$/ },
  { method: "POST", path: /^\/combined-views$/ },
  { method: "GET", path: /^\/combined-views\/\d+$/ },
  { method: "PATCH", path: /^\/combined-views\/\d+$/ },
  { method: "DELETE", path: /^\/combined-views\/\d+$/ },
  // API-75・76：項目をグループにする・グループを項目にする（D-166）
  { method: "POST", path: /^\/items\/\d+\/convert-to-group$/ },
  { method: "POST", path: /^\/groups\/\d+\/convert-to-item$/ },
  // API-90：旧画面の「全項目に繰り返しを設定」。D-264 で画面からはなくしたが、開いたままの旧画面が送っても
  // 404 にならないよう通す（Laravel は何も変えずに受け流す）
  { method: "POST", path: /^\/groups\/\d+\/repeat-items$/ },
];

/**
 * 通してよいAPIなら、その決まり（待つ長さ）を返す。並べていないAPIなら undefined。
 */
export function findAllowedRoute(
  method: string,
  path: string,
): AllowedRoute | undefined {
  return ALLOWED_ROUTES.find(
    (route) => route.method === method && route.path.test(path),
  );
}
