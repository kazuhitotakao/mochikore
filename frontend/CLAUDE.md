@AGENTS.md

# frontend（Next.js 16 / TypeScript）

全体のルールはルートの `CLAUDE.md`、理由と例は `docs/開発規約.md` の第3章を見る。
Next.jsは `node_modules/next/dist/docs/` の説明を優先する（インストールした版に合わせるため）。

## 使わないもの

- Cache Components（D-75）。`next.config.ts` に `cacheComponents`・`partialPrefetching` を足さない。
- Server Actions を初期版のAPI通信に使わない（D-76）。
- `middleware.ts` を使わない。`proxy.ts` だけで画面を守らない。
- データ取得ライブラリを入れない。`fetch` で足りる。

## Server Component と Client Component

- 既定は Server Component。操作が必要な部品だけ `'use client'` にする。
- 読み取り：Server Component から `lib/api/server.ts` を通して Laravel へ直接送る（D-76の例外）。
- 更新：Client Component から `/api/...` の Route Handler を通す。
- 表示の処理の中で更新系APIを呼ばない。SC-04・SC-13は画面を開いた後に呼ぶ。
- `params`・`searchParams`・`cookies()` は `await` する（Next.js 16で必須）。
- 本人のデータをサーバー側（`fetch` のキャッシュなど）と端末（localStorage など）にキャッシュしない。開いている間のメモリに残す画面（Next.js の `staleTimes`）と、最後に見ていたリストの内容（`features/lists/listSnapshot.ts`）は使い回してよい（D-148）。まだ保存できていない追加（`features/lists/unsavedItems.ts`、D-149）と、名前・メモの編集・削除に失敗した理由（`features/lists/unsavedEdits.ts`、D-150）も同じくメモリだけに持つ。
- SC-09の下書きは `useState` に置き、ブラウザへ保存しない（D-28）。持ち物の削除は押した時点で確定し、画面から戻す操作（「削除した持ち物」・API-25）は使わない（D-140）。
- SC-09 の下書きの形と、共同編集でほかのメンバーの変更を取り込む処理（`rebaseDraft`・`rebaseHistory`）は `features/grouping/draft.ts` にまとめる。共同編集のリスト（API-29 の `is_owner`・`member_count`）では、合図が届いたとき・保存が409のときに、下書きを捨てずに取り込む。409 の後も自動では送り直さない。共同編集でないリストの409は、今までどおり破棄を確かめてから読み直す（D-59・D-119）。
- localStorage に覚えてよいのは、SC-07のたたんだグループ・まとめ表示（SC-20）でたたんだリストのID（`features/lists/useCollapsedGroups.ts`）と、まとめ表示ごとの表示方法・上下の比率（`features/combined-views/useCombinedLayout.ts`）、文字の大きさ（`lib/textSize.ts`）だけ。読み書きは `lib/deviceMemory.ts` を通す。名前などの中身は入れない（D-110・D-124・D-125・D-135）。
- 認証が必要な画面へのリンク（`AppLink`）は `prefetch={false}` にする（D-36。先読みで期限を延ばさない）。例外は行き先に `loading.tsx` があるリンク（一覧のリスト・まとめ表示のカード、まとめ表示のリスト名）で、先読みは骨組みまでになり、ページの読み込み（Laravel への送信・期限の延長）は押してから行う（確かめた、D-148）。`loading.tsx` を外すときは `prefetch={false}` に戻す。
- 前の画面へ戻る「←」（`components/BackLink.tsx`）と、SC-06・SC-09 の保存後の戻りは、`lib/backNavigation.ts` の `goBackTo` を使う（D-146）。ひとつ前の履歴が行き先と同じなら（Navigation API で調べる）、`history.back()` で手元に残った画面をすぐ出す。戻った後の読み直しは、戻った画面が行う（D-148 の使い回しと同じ）。違うとき・調べられないときは今までどおり `push`・`replace` で移り、`useLinkStatus` で待つ間「←」の矢印を点滅させる。画面の状態を受け取った内容で始める部品は、新しい内容が届いたら取り込む（`ListDetail` は `list` が変わったら `applyRemoteList`。自分の保存の途中なら、終わってから読み直す）。
- 一度開いた画面の使い回し（D-148、利用者の指示）：`next.config.ts` の `staleTimes.dynamic` で30分、開いた画面をメモリに残し、移る・戻る・進むで押した瞬間に出す。ページは描くたびに `crypto.randomUUID()` の印（renderId）を作って渡し、`lib/pageReuse.ts` の `useReusedRender` で使い回した画面かを見分けて、出した直後に裏で読み直す。`router.refresh()` は手元に残したほかの画面も全部捨てるので、よく行き来する SC-05（`OwnListIndex`、API-05・65）・SC-07 と SC-20（`ListDetail`、`useRemoteListSync` の戻り値に `userActivity: true`）は API で中身だけを読み直して取り込み、そのほかのデータを読む画面には `components/RefreshWhenReused`（`router.refresh()`）を置く。`ListDetail` は使い回したとき、`features/lists/listSnapshot.ts` の最後に見ていた状態から始める（足した持ち物・付けたチェックが一瞬消えて見えないように）。読み直しで部品を作り直さないよう、SC-07 の `ListDetail` とまとめ表示の入れ物の key はリストの ID だけにし、`ListForm` は `updated_at`、`GroupingEditor` は `grouping_revision` で作り直す（古い値を保存しない）。中身が届くまでの画面は `app/lists/[listId]/(list)/loading.tsx`（ルートグループで SC-06・SC-09 を包まない）と `app/combined/[viewId]/loading.tsx` で、押したリンクから受け取った名前（`lib/openingTitle.ts`、リンクの onClick で覚える。まとめ表示はリストの数も）を本物の見出しと同じ位置に出し、持ち物の場所には何も出さない（灰色の仮の行・アイコン・点滅は使わない、利用者の指示）。まとめ表示の分割表示（2件）では、本物と同じく名前を「←」の行に小さく出す（`useCombinedLayout` の覚えた表示で決める、D-125）。ログイン・ログアウト・会員登録・退会の後は `lib/reloadTo.ts` でページを読み込み直し、前の人の画面をメモリに残さない。

## API通信

- `fetch` を画面に直接書かず、`lib/api/` を通す。
- `lib/api/server.ts` と `lib/api/forward.ts` は `import 'server-only'` にする。`process.env` も `server-only` のファイルで読む。
- ブラウザ → Laravel の中継は `app/api/[...path]/route.ts` から `lib/api/forward.ts` を呼ぶ。次の処理を `forward.ts` にまとめ、画面ごとに書かない。
  1. 更新系（POST・PATCH・PUT・DELETE）で Origin を確認する
  2. `lib/api/routes.ts` にあるメソッドとURLだけを通す
  3. HttpOnly Cookie のトークンを `Authorization: Bearer` へ移す
  4. 利用者の操作のときだけ `X-User-Activity` を付ける（自動処理・先読みには付けない）
  5. タイムアウトを付けて転送する。転送元のヘッダーをそのまま渡さない。利用者のIPは `lib/api/clientIp.ts` で読み、合言葉（`NEXTJS_PROXY_KEY`）付きで渡す（D-41）
  6. 401 なら Cookie を削除する。応答の形は変えず、204 は本文なしで返す
- トークンを扱う `login`・`register`・`logout`・`me`・`reset-password`（保存できたらCookieを消す）と、Server Componentの401でCookieを消す `session-expired`（D-76）は、共通の窓口とは別ファイルにする。
- Laravel のトークンをブラウザの JavaScript や localStorage へ渡さない。ブラウザへは `user` だけ返す。
- 共同編集の配信（F-35・D-119）：WebSocket は `lib/realtime/useListChannel.ts` だけで使う（pusher-js。laravel-echo は入れない）。チャンネルの認可は窓口の API-63 を通し、接続先（開発は `REVERB_APP_KEY`・`REVERB_PUBLIC_*`、公開先の Pusher は `PUSHER_APP_KEY`・`PUSHER_APP_CLUSTER`）は `lib/realtime/config.ts`（server-only）で読んで Server Component から渡す。`NEXT_PUBLIC_` は付けない。接続は画面に1本だけ作り、まとめ表示（SC-20）で複数のリストを聞くときもチャンネルだけを分ける（`X-Socket-ID` を1つにそろえるため、D-124）。
- 配信で届くのは合図だけ。SC-07 は `useRemoteListSync` が API-07 を、SC-09 は API-29 を読み直して反映する。合図・画面に戻ったときの読み直しは自動の通信なので `userActivity: false` にする（D-36）。
- データを変える通信は `clientApi` が数えている（送信中は読み直しを待たせ、`X-Socket-ID` を添えて自分を配信先から外す）。データを変えない POST だけ `mutates: false` を付ける。画面から `fetch` を直接呼ぶと数えられないので、必ず `clientApi` を通す。
- Cookie がないときは API-04 を呼ばず、ログイン前として表示する（D-80）。
- Cookie は `mochikore_token`。HttpOnly・SameSite=Lax・Path=/・期限はログインから1年。Secure は本番だけ有効にする（08_認証と構成、D-78）。
- 窓口が自分で返すエラー：Origin 不一致は 403 `origin_not_allowed`、許可していないAPIは 404 `not_found`、Laravel へつながらないときは 502 `server_error`（D-76）。

## 型と項目名

- `strict` を外さない。`any` を使わない。
- APIの項目は snake_case のまま使う（D-55）。camelCase へ変換しない。
- APIの型は `06_API詳細` に合わせて `src/types/api.ts` に書く。
- 日時は文字列で受け、表示時に `Asia/Tokyo` へ変換する。

## エラー処理

- `message` の文章で判定せず、必ず `code` で判定する（D-53）。
- 204 のときは JSON を読まない（D-62）。
- 401：ログインが必要な画面では SC-02 へ移動し、自動で送り直さない。公開画面では移動せず、ログイン前として表示を続ける（D-80）。
- 403 `email_not_verified` は SC-04 へ。409 は読み直しを案内し、自動で送り直さない。429 は `retry_after` で残り秒数を出す（持ち物を増やす操作の回数制限は、1分以上なら分で出す。D-97）。
- 500・通信失敗では共通の文言を出し、入力を残す。
- 保存が終わる前に「保存できた」と表示しない。

## 画面

- 375px 基準の1列、パソコンでは中央に最大 640px（D-73）。例外はまとめ表示（SC-20）だけで、`main` に `data-wide-page` を付け、幅1024px以上では最大1280pxにしてリストを横に並べる（1列320px以上、`layout.tsx`、D-124）。
- まとめ表示（SC-20、D-124）：各リストは SC-07 と同じ `ListDetail` に `combined`（`CombinedFrame`）を渡して出し、中身の処理を二重に作らない。リストそのものの操作（「…」）と説明文は出さず、見出し（リスト名・共同編集の印・たたむ矢印）を `sticky` で画面の上に残す。画面下の通知・エラーは `createPortal` で画面に1つの欄（`data-combined-footer`）へ出し、リスト名を添える。同じ画面に複数並ぶので、部品の中で固定の `id` を使わず `useId` かリストIDを付ける。SC-07 をまとめ表示から開いたときは `?from=combined-{id}` を付け、SC-06・SC-09 へ進んで戻っても「←」でまとめ表示へ戻す（`features/combined-views/returnPath.ts` の `listPagePath`）。
- まとめ表示の分割表示（SC-20、D-125）：リストが2件のスマホでは上下に分ける。形は globals.css の `can-split:`・`split:`（幅1024px未満・高さ480px以上、`split:` は `data-split` の中）で決める。行・見出しの大きさは、分割表示でも自動では詰めず、選んだ文字の大きさ（D-135）のままにする（利用者の指示）。開いたときから分割表示で描く。同じ条件を JS では `SPLIT_MEDIA` で読み、ドラッグの範囲（`restrictToScrollArea`）・キーボード（`useKeyboardFit`）など表示の後に動く処理だけに使う。画面の大きさ・キーボードで一時的に変える表示は覚えた値に書かない。境界線（`SplitDivider`）のドラッグ中は React で描き直さず、CSS 変数（`--split-top`・`--split-bottom`）だけを書き換える。キーボードで一方を広げたときは、開いている方に残りを全部使い（CSS 変数を1にする）、覚えた比率は変えない。もう一方は見出しだけにたたんで残す（どちらに入力しているか分かるように、利用者の指示）。この「たたむ」は `CombinedPane` の `collapsed` にだけ足し、覚えた「たたむ」と、`useKeyboardFit` が高さを判断する `data-collapsed` には入れない（入れると広げる・戻すが入れ替わり続ける）。たたんだ方の矢印は何もしない（押すとキーボードが閉じて元に戻る）。指の端末で文字の欄にカーソルが入ったら、キーボードが出きるのを待たずに、前にキーボードが出ていたときの見えている高さ（`expectedVisibleHeight`）で上下を先に縮める（出きった瞬間に一気に縮んでちらつかないように。1秒たっても出なければ戻す、D-134）。画面の高さと、どちらを広げるか（`expandedPane`）は同じコマで変える（`useKeyboardFit` が `requestAnimationFrame` の中で `flushSync` する。高さだけ先に変えると、上下とも細く縮んだ画面が1コマ出て2回変わって見える、利用者の報告）。閉じるときも、文字の欄からカーソルが外れたら、Safari の知らせ（閉じきってから届く）を待たずに元へ戻す。境界線は見出しのすぐ近く（見出し＋24px）まで指に合わせて動き、そこまで近づけた側をそのドラッグの中でたたみ、戻すと開く（`useCollapsedLists` の `set`。描き直しを待たずに続けて呼ぶため、切り替えの `toggle` は使わない）。入れ物の最小の高さは見出しの高さ（`usePaneHead` が測る `--pane-head`）。たたんだまま離したときは比率を覚え直さない。境界線は決まった位置へ吸い付かせない（止まっては跳ぶ動きになる、利用者の指示）。ダブルタップ・矢印キーで高さを一度に変えるときだけ、領域の `data-settling` の間 flex-grow の transition で動かす。比率を覚える（React で描き直す）のは、指を離した少し後・動かし終わってから。各リストは `CombinedPane`（memo）で出し、比率の保存やもう一方をたたむときに持ち物まで描き直さない。開いているリストは持ち物が少なくても比率のとおりの高さにし、中身に合わせて縮めない（境界線のドラッグとぶつかるため、利用者の指示）。たたんだリストは見出しの高さで止まり、空いた分はもう一方が使う（残りを全部配るよう、flex-grow は比率×1000）。上下のスクロール位置は `useSplitScrollMemory` がアプリを開いている間だけ覚え、ブラウザには保存しない。分割表示のアイコンはスイッチ（`role="switch"`）だが、利用者の指示で `SwitchIndicator` を使わずアイコンだけにする。
- 文字の大きさ（SC-12-11、D-135・D-153）：アカウント設定で小・中・大から選ぶ。リストの内容（SC-07）とまとめ表示（SC-20）は別に選び（利用者の指示）、`<html>` の `data-text-size` と `data-combined-text-size`（`small`・`medium`・`large`。`layout.tsx` が初めの `medium` を付けておく）で受け取る。まとめ表示の画面（`data-wide-page` の中）は後者を見る。小は何も変えない（文字16px・行44px）。`large:` は中と大（文字18px・行52px、チェック欄24px）、`xlarge:` は大だけ（文字20px・行60px、チェック欄28px）で、大の数値は `large:` に `xlarge:` を重ねて書く（どちらも globals.css。`split:` より前に定義）。初めは中。変えるのは SC-07・SC-20 の持ち物の行・グループとリストの見出し・追加欄・選ぶ表示だけ（SC-09・SC-11・SC-18 は変えない）。PC・スマホ・まとめ表示の分割表示を問わず同じ大きさにする。開いたときからその大きさで描くため、`layout.tsx` の `<head>` の文（`lib/textSize.ts` の `TEXT_SIZE_SCRIPT`）が React より先に覚えた値を読む。ここだけは `lib/deviceMemory.ts` を通さず、`<html>` に `suppressHydrationWarning` を付ける（Next.js の手引き preventing-flash-before-hydration のとおり）。選び直した後・別のタブ・開発中の作り直しでは `components/TextSizeSync.tsx` が印を合わせる。選ぶ部品（`features/auth/TextSizeSetting.tsx`）は値を書くだけにする。覚える値は `mochikore:text-size:list`・`mochikore:text-size:combined`。D-135 の頃の値（`mochikore:text-size`、大18pxは新しい中に、小は新しい小に引き継ぐ）と、D-126 のコンパクト表示（`mochikore:compact-display`、小で始める）は、リストの内容の大きさを選び直したら消す（D-153）。
- 写真（F-38・D-128）：表示は `components/Avatar.tsx`（写真がなければ `Icon` の `person` の人型）に1つにまとめる。選んだ写真は `features/auth/avatarImage.ts` でブラウザが256px四方のJPEG（60KBまで）に作り直し、data URL の文字にして API-71 に送る（窓口は文字の JSON だけを通すため。撮影場所などの情報もここで消える）。位置と大きさの調整（`AvatarCropDialog`）は canvas と pointer イベントで作り、ライブラリは入れない。写真（API-70）は Server Component から読むが、メール未認証の人には読まない（403 で SC-04 へ移ってしまうため）。
- リンクを送る（D-129）：招待リンク（SC-07-23）・限定公開のリンク（SC-07-4）の「送る」と、公開リスト詳細（SC-11-5）の「…」の「このページを送る」（`PublicListMenu`）は、`features/lists/shareSheet.ts` の `useCanShare`・`openShareSheet` を通す。出すのは共有画面を使える指で操作する端末（`(pointer: coarse)`）だけで、PC は「コピー」だけのまま。共有画面を閉じた（`AbortError`）ときは何も出さない。
- チェックした人（D-130）：`checked_by` の表示名を `ItemRow` で名前の右・「…」の左に出す（自分の分も出す。写真なし、幅80pxまでで省く）。出すのはチェック中の持ち物と、繰り返し利用のグループで「前回」の日付を出している持ち物（外しても前回チェックした人として残す）。`checked_by` は API-07 と API-11・37 だけが返すので、返さない応答（API-45・64）で持ち物を置き換えるときは `ListDetail` の `keepChecker` を通して前の値を残す。
- SC-09のグループ枠は640px未満で1列、640px以上で同じ幅の2列にする。最後が1つでも枠を広げず、件数の「（n件）」は途中で改行しない。長い名前は枠内で折り返す（D-73）。
- SC-09のグループは枠全体を元と同じ寸法・内容で動かし、影を付ける。グループを動かす間はDragOverlayを外し、持ち物を動かすときだけ名前を重ねて表示する。並べ替えは下書きにし、画面を離れるとき（「←」・ブラウザの戻る）にAPI-30で保存する。ブラウザの戻るは、最初に変更したときに同じURLの履歴を1つ足して受け止め、保存できてから足した分を戻してSC-07へ移る（D-58・D-59・D-98・D-113）。
- 指で押すボタン・リンクは、押せる範囲を44px四方以上にする。文字だけのリンク・ボタンには `tap-target`（globals.css）を付け、縦並び（flex-col）の中では `self-start` も付けて横いっぱいに広げない（D-73）。 入力欄の文字は、iPhone で拡大されないよう16pxより小さくしない（文字の大きさの小も16px、D-153）。
- 押せるボタン・チェック欄・選択肢の指の形は globals.css でそろえている。部品ごとに `cursor-pointer` を付けない。dnd-kit の `role="button"` は対象外（D-73）。
- 押したときの色（D-151、利用者が案から選んだ）：押している間は一段濃い色にし、画面を移るリンクは次の画面が出るまで残す。画面を移るリンクは `next/link` の `Link` を直接使わず、`components/AppLink.tsx` の `AppLink`（使い方は同じ。Server Component からも使える）を使う。中の `LinkPendingMark` が行き先を読み込む間だけ `data-link-pending` を置く（`BackLink` も同じ印を置く）。色は globals.css の `pressed:`（`:active` と `data-link-pending`）でそろえ、`btn-primary`・`btn-outline`・`btn-danger`・`text-link`・`back-button` は自分で持つ。そのほかの押せるものには、白・生成りの地の上なら `press`、薄い緑の地の上・選んでいる選択肢なら `press-soft`、文字だけのボタンは `press-text`（地を影で広げ、並びを変えない）を付ける。SC-05 のカードは `press-card`（中のリンクに `data-card-link`、「…」の下も含めてカード全体。左スワイプで動かしている間は外す）。スイッチは押すボタンに `group` を付けると `SwitchIndicator` が溝を濃くする。`group-pressed:` は祖先の `group` ならどれでも効くので、`group` を入れ子にしない。持ち物の行（名前・メモ）・チェック欄・グループの見出しの名前・SC-09 の持ち物と丸・選ぶ表示の行・チェック欄だけが切り替わる一覧の行・追加欄を開く空きには付けない（押した瞬間に表示が変わる・長押しでドラッグするため）。globals.css でマウスを重ねたときの色を書くときは `@media (hover: hover)` の中に置く（Tailwind の `hover:` と同じ。iPhone は押した後もほかを押すまで `:hover` が残るため）。
- 配色は生成り色の地と深い緑（02_画面の絵、D-73）。色は globals.css の名前（`bg-brand`・`text-muted`・`border-line`・`text-danger` など）、ボタン・入力欄・リンク・枠・ラベルは `btn-primary`・`btn-outline`・`btn-danger`・`field`・`text-link`・`card`・`tag` を使う。戻るボタン「←」は `BackLink`（見た目は `back-button`）を使う。オン・オフの切り替えは `SwitchIndicator` を使い、ボタンに `role="switch"`・`aria-checked` を付ける。アイコンは `Icon`（components/Icon.tsx）を使う。`zinc` などの色や色の値を部品に直接書かない。暗い表示用の配色は作らない。書体は Noto Sans JP（`layout.tsx` の `next/font/google`。自分のサイトから配る）。
- エラーや選択状態は、色だけでなく文字や形でも示す。
- 今の操作を取りやめるボタンは、ダイアログかどうかにかかわらず「キャンセル」にそろえる（確認のダイアログも入力用のダイアログも、選ぶ表示（n件選択中）を終える画面下のボタンも。`ConfirmDialog` の `cancelLabel` も同じ）。実行するボタンは、何をするかが分かる文言にする（「チェックを外す」「リストから抜ける」「グループを整理」など）（共通5・D-73）。
- 他人の文字を `dangerouslySetInnerHTML` で表示しない。
- 共同編集（D-119）：リストそのものの操作（リストを編集・公開・リンクで共有・招待・メンバーを外す・削除）は所有者にだけ出し、API-05・07 の `is_owner` で分ける。メンバーには中身の操作と「このリストから抜ける」（SC-05）を出す。共同編集中（メンバーがいる・招待リンクがある）は公開・リンクで共有を押せなくする。
- 招待中の印（D-138）：招待リンクを作って、まだ誰も参加していない自分のリストには、`CollaborativeBadge.tsx` の `InvitingBadge`（globals.css の `tag-pending`。`tag` と同じ大きさで点線の枠）を出す。SC-05 は API-05 の `is_inviting`、SC-07・SC-20 は API-07 の招待リンク（`invite`）で判定する。メンバーがいれば「共同編集」だけ。
- 公開（D-136）：公開しているのは公開した時点の写しで、元のリストを変えても変わらない。SC-07 の「…」と SC-06 の「公開内容を更新」は `useVisibilityToggle` の `requestRefresh`（API-73、確認は `RefreshConfirmDialog`）を使い、いつの内容かは `visibility.ts` の `publicContentLabel`（「11/29の内容」）で出す。「公開ページを見る」は `publicSearch.ts` の `publicListDetailFromListHref` で戻り先（そのリストの内容）を `from` に付け、SC-11 の「←」は `publicListBackHref` が公開リスト一覧と自分のリストの内容だけを受け付ける。持ち物を消しても自動で非公開にならない（D-51をやめた）。
- ログイン後の戻り先は同じサイト内だけにする。
- メール認証（SC-04、D-137）：確認メールのリンクから開いた画面（`EmailVerificationLink`）はログインを求めず、API-23 の後も自分のリストへ移らず「元の画面に戻ってください」を出す（元の画面を閉じた人向けに小さく「ログインして始める」）。会員登録・ログインの後の待ちの画面は `VerificationWatcher` が、前に出ている間は5秒ごと・戻ったときにすぐ API-04 を `userActivity: false` で読み直し、認証が済んだら `router.refresh()` で Server Component に行き先（招待の画面か SC-05）を決めさせる。トークンをタブの間で受け渡さない。招待は会員登録の画面から `/verify-email?invite=` で引き継ぐ。
- 招待リンクの文字（API-23 の応答・ログインの行き先・SC-04 の `invite` から取り出した値）を画面のパスへ入れるときは、`features/auth/nextPath.ts` の `invitePath` で形（32文字の英数字）を確かめる。会員登録（SC-03）は、ログイン（SC-02）から引き継いだ行き先が招待の画面のときだけ `invite_token` を送る（D-121）。
- 文字数の上限（D-143・D-145）：上限のある入力欄は `components/LimitedInput.tsx` の `LimitedInput`・`LimitedTextarea`（伸びる欄は `GrowingTextarea` の `maxChars`）を使う。中の `useCharLimit` がコードポイントで数えて上限を超える分を切り、日本語の変換中は切らずに確定したときに止める。`maxLength` は UTF-16 で数えて絵文字を多く数えるので使わない（C-01）。文字数は同じ部品の中の `components/CharCounter.tsx`（`useCharCounter`）が、上限の80%から、カーソルがある間だけ欄の中の右端（折り返す欄は最後の行の高さ）に「n/上限」（ふだんは `text-muted`、上限で `text-danger`）で出す。各画面で文字数を別に置かず、欄の下に文字数の行を作らない（利用者の指示）。80%未満は欄の幅をすべて使う。80%以上は、最後の行の文字の右に空きがあれば余白はそのまま、空きがなくなったら欄の右を空け（`padding-right` を描いた後に付ける）、80%を下回るまで空けたままにする（折り返しと高さが入力のたびに変わらないように）。説明文のような高さの決まった欄は、出すときはいつも空ける。上限の数は `validation.ts` などの定数（`TITLE_MAX_LENGTH` など）に置き、09_バリデーションとサーバーの値にそろえる。
- ダイアログ（D-143）：`<dialog>` は `showModal()` を直接呼ばず、`components/openModal.ts` の `openModal` で開く（ボタン・選択肢・入力欄でなくダイアログ自体にカーソルを置き、枠の線を出さない。Tab では最初の項目へ移れる）。ダイアログの中の部品に `autoFocus` を付けない。
- Enter・欄外保存は、IMEの変換確定や連打・blurの重なりで二重送信しない。連続入力のinputを保ち、次の下書きを消したり移動済みのフォーカスを奪ったりしない（D-73）。
- SC-07 の持ち物の追加欄（`features/lists/AddItemRow.tsx`）はふだん閉じて何も描かず、iPhone のリマインダーのように一覧の下の空き（最後の持ち物の下の1行分の透明な「持ち物を追加」ボタンと、SC-07 では `ListDetail` の画面の下までの空き）を押すと開く。押した瞬間に「…」のメニュー（`data-menu-trigger`）・スワイプで開いた行（`data-swipe-layer`）・入力中の欄があれば、閉じるだけにして開かない（window の capture で先に判定する）。空のEnter・Esc・空のまま欄外で閉じ（空のEnterで必須エラーは出さない。指の端末ではカーソルを外す）、入力して欄外を押したら行を出してすぐ閉じる（D-149）。欄外を押したかは、指を動かさずに離したとき（pointerup）で決め、なぞるスクロール（pointercancel・10pxより動いた）では閉じない（スクロールの途中で欄が縮み、キーボードも下がって位置が飛ぶため）。見える持ち物がないとき（0件・チェック済みを隠していて全部チェック済み。たたんだグループの中は見えるものとして数える＝`ListDetail` の `visibleItems`）は `pinned` で出したままにし、欄外・空のEnter・Escでも閉じない（D-142。Escは文字を捨てる。指の端末の Enter・Esc はカーソルを外す）。入力を始めたら開いた扱い（`open`）にして、最初の1件を足した後も続けて入力できるようにする。フォーカスは自動ではしない。スマホでキーボードを出すため、押した処理の中で `flushSync` で描いてからフォーカスする。指で操作する端末では、追加欄にカーソルを置いたとき・Enter で続けて足したときと、行の名前・メモの編集を始めたときに、`lib/keepAboveKeyboard.ts` で入力中の範囲（名前とメモの欄）をキーボードのすぐ上（8px）に置く（iPhone の Safari は欄を見えている範囲の真ん中寄りまで上げ、上がりすぎるため。カーソルを置く前の位置より上へは戻さず、指で画面に触れたら止める。まとめ表示の分割表示では動かさない）。Safari が動かした画面を後から戻すと「一瞬上にずれて戻る」ので、Safari には動かさせない：コードでカーソルを置くときは `focusWithoutReveal`（指の端末だけ `preventScroll`）を使い、名前・メモの欄には `focusOnTapProps` を付けて、まだカーソルのない欄を指で押したとき（動かさず0.5秒以内に離した）もこちらでカーソルを置く（カーソルは文の最後）。画面を動かすのは keepAboveKeyboard の1回だけにし、パソコン用の `scrollIntoView` と続けて動かさない。iPhone の Safari はスクリプトでスクロールできる範囲をキーボードの分だけ広げないので、キーボードが出ている間は body の下にキーボードの高さ（＋8px）の余白（padding）を足し、閉じたら外す（margin では広がらない）。Safari はキーボードが出きってから大きさを知らせるので、前にキーボードが出ていたときの見えている高さ（`lib/screenKeyboard.ts` の `expectedVisibleHeight`、アプリを開いている間だけ覚える。キーボードの出入りで innerHeight が変わる端末でもずれないよう、キーボードの高さではなく見えている高さを覚える）で押した瞬間から合わせ始め、届いたら直す。画面は上げるだけで下げない（上がってから下がるとカクついて見える、利用者の指示）。動かした後は届いたかを確かめ（すぐ動かしたときは2コマ後、なめらかに動かしたときは0.4秒後）、届いていなければやり直す。届かないからといって下の余白は増やさない（増やすと、入力中にどこまでも下へスクロールできてしまう、利用者の報告）。iPhone の Safari は、キーボードが出ている間に画面が動くと、見えている範囲（visual viewport）だけが画面全体の中でずれ（`visualViewport.offsetTop` が増え、`scrollY` は変わらない）、`scrollBy` は「`scrollY` から数えた位置に見えている範囲の上端を置く」ので、ずれている分だけ足りなくなる（Enter で続けて足すと2件目から動かず、次の追加欄がキーボードの上のバーに隠れる、利用者の報告）。この動きをする端末（初めの見立ては WebKit＝`GestureEvent` がある）では、ずれの分（`offsetTop`）を足して頼み、動かした結果が見立てと逆なら切り替える（`scrollPlacesVisibleArea`。実機では未確認の見立てなので、決め打ちにしない）。カーソルが入力中の範囲にある間は、キーボードの高さが変わるたび（日本語の変換候補が出たときなど）に合わせ、範囲の外へ出たら終わる。まとめ表示の分割表示では、画面ではなくそのリストの入れ物（`data-split-scroll`）の中を動かす（`useKeyboardFit` が高さを変えた次の描画の後）。追加欄の `scroll-mb-24`（パソコンで下の帯に隠れないための余白）は、指の端末では `pointer-coarse:scroll-mb-2` にする（入力中は帯を隠すので、空けるとキーボードの上に隙間ができる）。「よく使う項目から追加」は、SC-07 では画面の下に固定した帯の右端（選ぶ表示の間と、指の端末で入力欄にカーソルがある間・キーボードが出ている間（`lib/screenKeyboard.ts`）は出さない。iPhone の Safari はカーソルのある欄を消しても focusout を出さないので、visualViewport の resize でも読み直す）、まとめ表示では各リストの下の右端（D-134）。
- 持ち物の名前の欄（SC-07-8 の編集・SC-07-13 の追加欄、D-142）：`ItemNameField`（`GrowingTextarea` で折り返して縦に伸びる textarea）を使い、1行の `input` にしない。Enter は keydown で止めて確定し、keydown で止まらなかった改行（`beforeinput` の insertLineBreak・insertParagraph）も `onEnterKey` で確定する。貼り付けた改行・タブは空白に置き換える（V-08）。textarea は文字が上に寄るので、枠の上下の余白（`ITEM_NAME_FIELD` の 4.5px）で1行目を中央に置き、チェック欄は `FIRST_LINE` の箱で名前の1行目にそろえる。グループ名の欄は今のまま `input`。
- 持ち物を全部削除（D-142）：「…」の③の「選んで削除」の下（いちばん下、利用者の指示）。持ち物かグループが1件以上のときだけ出し、確認を開いたときの全部の持ち物とグループ（隠れたチェック済み・たたんだグループの中も）を API-38 で消す。確認の文は0件の側を書かない。
- 持ち物のメモ（D-141、V-33）：メモの入力欄は `features/lists/MemoField.tsx` の `MemoField`（Enter は改行、書いた行の分だけ伸びる、16px、200文字で止まる）を使う。追加欄は名前の欄の下に「メモを追加」を出し、2つの欄の間を移っても登録・閉じない（`relatedTarget` が追加欄の中なら欄外にしない。欄外のタップで `blur` させる処理も2つの欄をまとめて扱う）。メモだけを書いて欄外・空のEnterでは閉じずに名前の必須エラーを出す。行の編集は名前・メモのどちらを押しても2つの欄を出し（`flushSync` で描いてから押した方へフォーカス）、変わった項目だけを API-11 に送る。名前とメモを両方空にして確定したら、API-11 の代わりに API-12 でその持ち物を確認なしで削除する（名前だけ空でメモが残るときは必須エラー、D-144）。編集・追加欄の入力エラーはその欄のすぐ下に出し、通信の失敗・件数の上限など欄に関係しないエラーは行の下（追加欄では確定した行の下、D-149。編集・削除は保存を待たないので行の下、D-150）に出して欄を赤くしない（D-145）。編集でもメモが空で入力していない間は、追加欄と同じく枠を出さず「メモを追加」を小さく薄い文字で出す（枠の太さ・余白は同じにして、押して枠が出ても文字の位置を変えない）。表示は名前の下に小さめの薄い文字（`whitespace-pre-wrap`、全文）。メモがない行は並びを変えないよう、チェック欄などを包む要素を `contents` にし、メモがある行・編集中だけ `items-start` と1行目の高さの箱（`FIRST_LINE`）で名前の1行目にそろえる。SC-11・SC-18 も名前の下に出し、SC-09 には出さない。よく使う項目には覚えない。
- グループのチェックの動き（D-122）：繰り返し利用（`check_mode` が `repeat`）のグループの持ち物は、チェックしても隠さず、行に前回チェックした日（`features/lists/lastChecked.ts`）を出す。「チェック済みを表示（n件）」「チェック済みを削除（n件）」と、全部チェック済みのグループを隠す処理（D-101）は、通常のグループとグループに入っていない持ち物だけを対象にする（SC-07 は `hidesWhenChecked`、SC-09 は下書きの設定・所属で判定）。チェックは自動では外れない。画面を開いたまま日本時間の0時を過ぎたとき・戻って日付が変わっていたとき（`useTokyoDay`）は、前回の日付の表示だけを描き直し、読み直さない。SC-07 の繰り返し利用のグループの中は、未チェックを上・チェック済みを下に並べる（`arrangeInGroup`）。保存した順番（`sort_order`）は変えず、表示だけを変える。付けた持ち物は1秒たってから下へ（`sinkLater`）、外したらすぐ上へ移し、`AnimatedItemList` で滑らかに動かす。ドラッグで反対側へ置いたときは、同じ側の端に並べる（`anchorInRepeatGroup`）。グループのチェックをまとめて外す操作は、見出しのボタンから開くダイアログ（`CheckModeDialog`、API-37）の上に、「チェック済み n件」と小さい「チェックを外す」を1行に並べて置き、下の「チェックの動き」と線で分ける（利用者の指示）。設定を選ぶ欄は `features/grouping/CheckModeField.tsx`、「繰り返し利用」の文字の印（SC-09・SC-11・SC-18）は `features/lists/RepeatBadge.tsx` を共有する。SC-07 の見出しは文字の印を出さず、たたむ矢印の左のボタンを、通常は「…」、繰り返し利用はくり返しの矢印（`Icon` の `repeat`）にする（利用者の指示）。
- チェック済みを表示（D-139、利用者が案から選んだ）：SC-07 はリスト名の行の右端（1行目の字面の高さにそろえる。Noto Sans JP の字は行の真ん中より少し下なので、ボタンを1.5px・まとめ表示は1px下げる）、まとめ表示は各リストの見出しのたたむ矢印の左（たたんでいる間は出さない）に、持ち物のチェック欄と同じ大きさの四角（globals.css の `check-square`・`check-square-on`。文字の大きさ「大」では `large:size-6`）と件数だけの `ShowCheckedToggle` を置き、一覧の上に専用の行を作らない（`role="switch"`、読み上げと `title` は「チェック済みを表示（n件）」。隠している間はチェックなしの四角と灰色の件数、表示中はチェックありの四角と緑の件数に薄い緑の地。四角と件数を含むボタン全体を押せる。`SwitchIndicator` は使わない）。隠すもの（チェック済みの持ち物か、チェックを付けた空のグループ）がないときは出さず、表示中に隠すものがなくなったら自動でオフに戻す（`ListDetail` の `hasHideable`。次にチェックしたときはオフのまま出す）。SC-09 は文字＋スイッチの `ShowCheckedSwitch` のまま。
- SC-07 のグループの見出しの件数「（n件）」は、たたんだときだけ薄い色（`text-faint`）で出し、開いているときは出さない（利用者の指示、D-110）。チェックの動きのボタンとたたむ矢印は見出しの `h2` の外に置き、件数の有無で位置を変えない。選ぶ表示（`SelectionList`）と SC-09 の件数は、今までどおりいつも出す。
- SC-07 で持ち物を重ねてグループにした直後は、画面下の通知に「元に戻す」を添える（API-64、D-123）。出すのはほかの通知と同じ5秒だけで、延ばさない（利用者の指示）。戻せないとき（その間にリストが変わった）は、Laravel の文を画面下のエラー欄に出し、自動では読み直さない。
- チェック（D-146、利用者の指示）：持ち物のチェック・グループの見出しのまとめてチェック・空のグループのチェックは、押した瞬間に表示を変え、隠す・下へ動かすのもすぐ始める。保存（API-11・37・42）は `features/lists/itemSaveQueue.ts` の `enqueueItemSave` で押した順に1つずつ裏で送る（名前・メモの編集、1件の削除と同じ順番に並べる、D-150）（行は1秒で隠れて消えるので、保存と失敗の扱いは `ItemRow` ではなく `ListDetail` が持つ）。送る前に同じ持ち物を押し直したら最後の状態だけを送り（`pendingItemChecks`）、失敗したらその操作の前の状態に戻して画面下のエラー欄に出す。自動では送り直さない。保存の応答では前回の日付・チェックした人だけを取り込み、チェックは画面のまま（その後にまた押したかもしれないため、`mergeSavedCheckDetails`）。チェックを付けた直後は、チェックした人を空にしておく（前の人の名前を出さない、D-130）。チェック操作の取り消しは、今回変更したIDだけを押した瞬間に戻す（D-99・D-101）。「チェックを全部外す」・まとめての削除は、今までどおり保存できてから変える（追加は D-149、名前・メモの編集と1件の削除は D-150）。
- 持ち物の追加（D-149、利用者が案から選んだ）：追加欄（`AddItemRow`）で確定したら、保存を待たずに `UnsavedItemRow` の行を出して欄を空にし、保存（API-10）は `features/lists/unsavedItems.ts` が確定した順に1つずつ裏で送る。まだ保存できていない行は一覧（`items`）に入れず、追加欄の上（未分類の最後）に出すので、件数・ドラッグ・選ぶ表示・共同編集の読み直しの対象にならない。行は押せない（チェック欄は押せない四角、「…」なし）。保存できたら、`onAdded` で一覧に足すのと行を消すのを同じ描き直しにまとめ、同じ位置・大きさで入れ替える（行の見た目は `ItemRow` とそろえ、未分類の入れ物の `gap-1` の分も合わせる。`useSyncExternalStore` は描き直しが分かれて一瞬消えるので使わない）。`ListDetail` の `handleAdded` は同じ ID を二重に足さない。失敗したら行を残し、行の下に理由と「もう一度追加」「取り消す」を出す。自動では送り直さない。保存中・失敗した行はリストごとにメモリに持ち、画面を離れて戻っても出す。「よく使う項目から追加」は今までどおり保存できてから出す。
- 名前・メモの編集と1件の削除（D-150、利用者が案から選んだ）：`ItemRow` は保存を待たない。名前・メモを確定したら欄を閉じ、`features/lists/unsavedEdits.ts` の `saveItemEdit` が書いた内容を持って裏で API-11 を送る。行は `withUnsavedEdit` で書いた内容を出し（選ぶ表示も同じ）、保存中もチェック・並べ替え・「…」・もう一度の編集をそのまま使える。保存の応答では名前・メモだけを取り込み、チェックは画面のまま（`handleEdited`。保存中に付けたチェックを戻さない）。保存中にもう一度編集したら、前に変えた項目も一緒に送り、送る前なら新しい方だけを送る。失敗したら書いた内容のまま、行の下に理由と「もう一度保存」「取り消す」（`SaveFailedNotice`、D-149 の行と共有）を出し、自動では送り直さない。「…」の削除・左スワイプ・名前とメモを全部消して確定（D-144）は、`ListDetail` の `handleDeleteItem` が押した瞬間に一覧から外し、API-12 を裏で送る。失敗したら元の位置に戻し、その行の下に理由を出す（名前と左端をそろえる）。チェック・編集・削除は `enqueueItemSave` で同じ順番に送る（削除の後に届いた保存が404にならないように）。削除する持ち物の、まだ送っていない編集は送らない（`discardItemEdit`）。保存中・失敗した編集と削除の理由はリストごとにメモリに持ち、画面を離れて戻っても出す。まとめての削除（選んで削除・チェック済みを削除・全部削除）は確認の後なので、今までどおり保存できてから消す。
- SC-07のドラッグ中は、並び順・所属の仮表示を保存済みデータと分ける。移動先はすき間と周りの行の動きで示し、黒枠で囲わない。離して変更が確定したときだけAPI-19へ1回送る。Esc・対象外・変更なしでは送らず、通信で届いた追加や更新を失わない（D-95・D-98）。グループの見出しを動かす間はDragOverlayを外す（置いたままだと離したときに一度消える）。
- SC-07の未分類の持ち物の行の真ん中に重ねたときは、並べ替えずに重ねる相手にする。ただし重ねてから0.5秒（`ListDetail` の `COMBINE_DWELL_MS`）たつまでは相手にせず、印も出さない（D-152、利用者の指示。通り過ぎただけでグループにならないように）。その間に離したら並べ替えとして扱い（今見えている位置に置く）、真ん中から外れたら数え直す。離したときは `combineTargetRef`（待ち終えた相手）だけを見る。周りの行は動かさず、重ねられた行を実線の緑の枠で示す。離したらAPI-45を1回送り、保存できてから見出しに変える（D-111）。判定は `itemSorting.ts` の `detectUngroupedTarget` にまとめ、キーボードでは重ねない。

## 命名

- コンポーネント `ItemRow.tsx`、フック `useXxx.ts`、その他 camelCase、URLのフォルダは小文字とハイフン、定数 `MAX_ITEMS`。
- 置き場所：複数画面の部品は `src/components/`、機能ごとは `src/features/`（lists・grouping・saved-items・auth・combined-views）。

## 品質管理

- `eslint.config.mjs` は生成されたまま使う。独自ルールを足さない。
- Prettier は設定ファイルを作らず既定のまま使う。
- テストライブラリ（Vitestなど）は相談してから追加する。
