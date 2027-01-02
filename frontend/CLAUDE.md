@AGENTS.md

# frontend（Next.js 16 / TypeScript）

全体のルールはルートの `CLAUDE.md`、理由と例は `docs/開発規約.md` の第3章を見る。
Next.jsは `node_modules/next/dist/docs/` の説明を優先する（インストールした版に合わせるため）。
機能ごとのコードの作りと理由は `docs/画面の作り.md` にある。触る機能の節を、下の「機能ごとの作り」の一覧で探して先に読む。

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
- 本人のデータをサーバー側（`fetch` のキャッシュなど）と端末にキャッシュしない。例外は、開いている間だけメモリに持つもの（Next.js の `staleTimes` の画面、`features/lists/listSnapshot.ts`・`unsavedItems.ts`・`unsavedEdits.ts`・`useOwnListSearch.ts` の最後の検索、`features/lists/undoableReuses.ts`、`features/lists/unsentChecks.ts`（localStorage にも覚える、D-303）、`features/saved-items/savedCandidates.ts`。D-148〜D-150・D-176・D-206・D-289・D-302）、通信できないときのために Cache Storage に覚える、開いたリストの中身（`lib/offlineContents.ts` だけで読み書きする。写真・メールアドレス・招待と限定公開のリンクは入れない、D-304）と、次の localStorage だけ（画面の作り 1・19）。
- localStorage に覚えてよいのは、たたんだグループ・リスト（`features/lists/useCollapsedGroups.ts`。グループは SC-07 と SC-09 で別々に覚える、D-300）、まとめ表示の表示方法と比率（`features/combined-views/useCombinedLayout.ts`）、文字の大きさ（`lib/textSize.ts`）、テキストでコピーの形式（`features/lists/TextExportDialog.tsx`）、最後の画面（`lib/lastScreenMemory.ts`）、SC-05 で公開リストの入口を画面の下の帯に出していたか（`lib/publicBar.ts`、D-209）、リストの上の買い足し候補の行（SC-07-30）の見送りと表示の設定（`features/lists/useRestockBar.ts`。利用者・リスト・項目のIDと日時の数字だけ、D-279）、まだ送っていないチェック（`lib/unsentChecksMemory.ts`。ID・付けたか外したか・日時だけ、D-303）だけ。読み書きは `lib/deviceMemory.ts` を通し、名前などの中身は入れない（画面の作り 1）。覚えるものを足す・やめるときは、プライバシーポリシー（SC-16）の「端末に保存する設定」も直す（D-296）。
- SC-09の下書きは `useState` に置き、ブラウザへ保存しない（D-28）。たたんだ丸だけは端末に覚える（表示だけで、下書きには入れない。D-300、画面の作り 14）。SC-07 の持ち物の削除は押した時点で確定する（D-140）。戻すのは、1件の削除ができた後に画面下の通知に5秒出す「元に戻す」（API-25）だけで、「削除した持ち物」の一覧は持たない（D-255）。SC-09 の削除は下書きで、「←」で保存する（D-186）。
- SC-09 の下書きの形と、共同編集でほかのメンバーの変更を取り込む処理は `features/grouping/draft.ts` にまとめる。409 の後も自動では送り直さない（D-59・D-119、画面の作り 14）。
- 認証が必要な画面へのリンク（`AppLink`）は `prefetch={false}` にする（D-36。先読みで期限を延ばさない）。例外は行き先に `loading.tsx` があるリンク（一覧のリスト・まとめ表示のカード、まとめ表示のリスト名）で、先読みは骨組みまでになり、ページの読み込み（Laravel への送信・期限の延長）は押してから行う（確かめた、D-148）。`loading.tsx` を外すときは `prefetch={false}` に戻す。長押しのプレビュー（SC-05-14）のリンクだけは `prefetch={true}` で画面全体を先に読み（長押しは利用者の操作なので期限を延ばしてよい）、その画面を開いたら `lib/pageReuse.ts` の `rememberPrefetched` で使い回しと同じく裏で読み直す（D-235）。
- 前の画面へ戻る「←」（`components/BackLink.tsx`）と、SC-06・SC-09 の保存後の戻りは、`lib/backNavigation.ts` の `goBackTo` を使う（D-146、画面の作り 1）。
- 一度開いた画面は30分メモリに残して使い回し、出した直後に裏で読み直す（D-148・D-198）。使い回したときの読み直しに `router.refresh()` を使わない（手元に残したほかの画面も全部捨てるため）。API で中身だけを読み直す（`lib/pageReuse.ts` の `useReusedRender`・`useReusedValue`）。変更の後にほかの画面へ反映するための `router.refresh()` は残す。画面ごとの仕組みは画面の作り 1。
- 読み直しで部品を作り直さないよう、SC-07 の `ListDetail` とまとめ表示の入れ物の key はリストの ID だけにする（画面の作り 1）。
- ログイン・ログアウト・会員登録・退会の後は `lib/reloadTo.ts` でページを読み込み直し、前の人の画面をメモリに残さない。

## API通信

- `fetch` を画面に直接書かず、`lib/api/` を通す。
- `lib/api/server.ts` と `lib/api/forward.ts` は `import 'server-only'` にする。`process.env` も `server-only` のファイルで読む。
- ブラウザ → Laravel の中継は `app/api/[...path]/route.ts` から `lib/api/forward.ts` を呼ぶ。次の処理を `forward.ts` にまとめ、画面ごとに書かない。
  1. 更新系（POST・PATCH・PUT・DELETE）で Origin を確認する
  2. `lib/api/routes.ts` にあるメソッドとURLだけを通す
  3. HttpOnly Cookie のトークンを `Authorization: Bearer` へ移す
  4. 利用者の操作のときだけ `X-User-Activity` を付ける（自動処理・先読みには付けない）
  5. タイムアウト（10秒）を付けて転送する。長くかかる写真の読み取り（API-99）だけは、`routes.ts` の `timeoutMs` で55秒にする（D-310）。転送元のヘッダーをそのまま渡さない。利用者のIPは `lib/api/clientIp.ts` で読み、合言葉（`NEXTJS_PROXY_KEY`）付きで渡す（D-41）
  6. 401 なら Cookie を削除する。応答の形は変えず、204 は本文なしで返す
- トークンを扱う `login`・`register`・`logout`・`me`・`reset-password`（保存できたらCookieを消す）と、Server Componentの401でCookieを消す `session-expired`（D-76）は、共通の窓口とは別ファイルにする。
- Laravel のトークンをブラウザの JavaScript や localStorage へ渡さない。ブラウザへは `user` だけ返す。
- 共同編集の配信（F-35・D-119）：WebSocket は `lib/realtime/useListChannel.ts` だけで使う（pusher-js。laravel-echo は入れない）。チャンネルの認可は窓口の API-63 を通し、接続先（開発は `REVERB_APP_KEY`・`REVERB_PUBLIC_*`、公開先の Pusher は `PUSHER_APP_KEY`・`PUSHER_APP_CLUSTER`）は `lib/realtime/config.ts`（server-only）で読んで Server Component から渡す。`NEXT_PUBLIC_` は付けない。接続は画面に1本だけ作り、まとめ表示（SC-20）で複数のリストを聞くときもチャンネルだけを分ける（`X-Socket-ID` を1つにそろえるため、D-124）。
- 配信で届くのは合図だけ。SC-07 は `useRemoteListSync` が API-07 を、SC-09 は API-29 を読み直して反映する。合図・画面に戻ったときの読み直しは自動の通信なので `userActivity: false` にする（D-36）。
- データを変える通信は `clientApi` が数えている（送信中は読み直しを待たせ、`X-Socket-ID` を添えて自分を配信先から外す）。データを変えない POST（API-63・99）だけ `mutates: false` を付ける。画面から `fetch` を直接呼ぶと数えられないので、必ず `clientApi` を通す。利用者が途中でやめられる通信には `signal` を渡す（打ち切っても、Laravel の処理は止まらない）。
- Cookie がないときは API-04 を呼ばず、ログイン前として表示する（D-80）。
- Cookie は `mochikore_token`。HttpOnly・SameSite=Lax・Path=/・期限はログインから1年。Secure は本番だけ有効にする（08_認証と構成、D-78）。
- ほかに置く Cookie は、ホーム画面から閉じて開き直したときにサーバーが移す先の `mochikore_resume`（最後の画面の URL だけ。`lib/lastScreen.ts`、D-220）だけ。名前などの中身は入れない（画面の作り 4）。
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
- チェック（SC-07・SC-20 の API-11・37・42）だけは、通信の失敗（つながらない・10秒返事がない・502〜504。`features/lists/unsentChecks.ts` の `isConnectionFailure`）で戻さず、「送っていないチェック」として残して後から自動で送る（D-302）。500・入力の誤りは今までどおり戻して理由を出す。追加・編集・削除などほかの操作には広げない（自動で送り直さないまま）。
- 「選んで追加」（SC-08）の読み込み（D-298）：開いたとき・通信が戻ったときの読み込みの失敗は赤いエラーにしない（出せる候補は出し、「いつもの」は選べる）。エラーは「追加」を押して失敗したときに出す。版（`grouping_revision`）が読めていなければ「追加」を押したときに読む。通信が戻ったときの読み直しは、読めていないものだけ・合図1回につき1回・`userActivity: false`。決まりは `features/saved-items/panelReads.ts`（画面の作り 11）。
- 保存が終わる前に「保存できた」と表示しない。

## 画面の共通の決まり

- 375px 基準の1列、パソコンでは中央に最大 640px（D-73）。例外はまとめ表示（SC-20）だけで、`main` に `data-wide-page` を付け、幅1024px以上では最大1280pxにしてリストを横に並べる（1列320px以上、`layout.tsx`、D-124）。
- 指で押すボタン・リンクは、押せる範囲を44px四方以上にする。文字だけのリンク・ボタンには `tap-target`（globals.css）を付け、縦並び（flex-col）の中では `self-start` も付けて横いっぱいに広げない（D-73）。項目・グループの見出しのチェック欄は、見た目（20・24・28px）を変えずに `check-tap`（globals.css）で広げる（名前と重ならないよう右へ8px・左へ16px、D-274）。例外は文字の大きさ「小」の項目の行だけで、行を40pxに詰めるため、隣の行と重ならないよう行の中の押せる範囲の高さも40pxにする（`xsmall:`、D-291、利用者が案から選んだ）。グループの見出しは44pxのまま。項目の行の高さを変えるときは、`ItemRow`・`UnsavedItemRow`・`SelectionList`・`AddItemRow`・浮かせた行（`ListDetail`）・`LoadingRows`・写真の確認画面（`ReviewList`・`ItemFields`）をそろえる。入力欄の文字は、iPhone で拡大されないよう16pxより小さくしない（項目の表示を「小」の14pxにしたときも、D-153）。
- 押せるボタン・チェック欄・選択肢の指の形は globals.css でそろえている。部品ごとに `cursor-pointer` を付けない。dnd-kit の `role="button"` は対象外（D-73）。
- 押したときの色（D-151、利用者が案から選んだ）：押している間は一段濃い色にし、画面を移るリンクは次の画面が出るまで残す。画面を移るリンクは `next/link` の `Link` を直接使わず、`components/AppLink.tsx` の `AppLink`（使い方は同じ。Server Component からも使える）を使う。中の `LinkPendingMark` が行き先を読み込む間だけ `data-link-pending` を置く（`BackLink` も同じ印を置く）。色は globals.css の `pressed:`（`:active` と `data-link-pending`）でそろえ、`btn-primary`・`btn-outline`・`btn-danger`・`text-link`・`back-button` は自分で持つ。そのほかの押せるものには、白・生成りの地の上なら `press`、薄い緑の地の上・選んでいる選択肢なら `press-soft`、文字だけのボタンは `press-text`（地を影で広げ、並びを変えない）を付ける。SC-05 のカードは `press-card`（中のリンクに `data-card-link`、「…」の下も含めてカード全体。左スワイプで動かしている間は外す）。スイッチは押すボタンに `group` を付けると `SwitchIndicator` が溝を濃くする。`group-pressed:` は祖先の `group` ならどれでも効くので、`group` を入れ子にしない。持ち物の行（名前・メモ）・チェック欄・グループの見出しの名前・SC-09 の持ち物と丸・選ぶ表示の行・チェック欄だけが切り替わる一覧の行・追加欄を開く空きには付けない（押した瞬間に表示が変わる・長押しでドラッグするため）。globals.css でマウスを重ねたときの色を書くときは `@media (hover: hover)` の中に置く（Tailwind の `hover:` と同じ。iPhone は押した後もほかを押すまで `:hover` が残るため）。
- 配色は生成り色の地と深い緑（02_画面の絵、D-73）。色は globals.css の名前（`bg-brand`・`text-muted`・`border-line`・`text-danger` など）、ボタン・入力欄・リンク・枠・ラベルは `btn-primary`・`btn-outline`・`btn-danger`・`btn-danger-outline`・`field`・`text-link`・`card`・`tag` を使う。押すとその場で何かが起きる操作は下線の文字にせず枠のボタンにする（赤い操作は `btn-danger-outline`、行の中・通知・エラーの中は `btn-sm tap-target` を足す。確認で確定する赤は塗りの `btn-danger`）。`text-link` は文の中のリンク・メールアドレス・目次・ページ下の補助の行き先だけに使い、ボタンと並べて選ぶもの・通知の「開く」・エラーの中の次の操作はボタンにする（D-191、利用者が AI の判断に任せた）。戻るボタン「←」は `BackLink`（見た目は `back-button`。白い丸44px・矢印22px、同じ行の「…」・印・スイッチは丸と中央をそろえる、D-162）を使う。オン・オフの切り替えは `SwitchIndicator` を使い、ボタンに `role="switch"`・`aria-checked` を付ける。アイコンは `Icon`（components/Icon.tsx）を使う。`zinc` などの色や色の値を部品に直接書かない。暗い表示用の配色は作らない。書体は Noto Sans JP（`layout.tsx` の `next/font/google`。自分のサイトから配る）。
- エラーや選択状態は、色だけでなく文字や形でも示す。
- 今の操作を取りやめるボタンは、ダイアログかどうかにかかわらず「キャンセル」にそろえる（確認のダイアログも入力用のダイアログも、選ぶ表示（n件選択中）を終える画面下のボタンも。`ConfirmDialog` の `cancelLabel` も同じ）。実行するボタンは、何をするかが分かる文言にする（「チェックを外す」「リストから抜ける」「項目を整理」など）（共通5・D-73）。
- 確認ダイアログを追加するときは `ConfirmDialog` を使う。短い操作名を太字の見出しにし、本文で何をするかを確認する。補足は本文の次の段落に置き、注意事項は余白を空けて小さめの控えめな色で出す。左に「キャンセル」、右に実行ボタンを置き、削除などは実行ボタンを赤にする。行内で確かめる操作にも、同じ文言と表示の順序を使う（共通5・D-73）。
- 他人の文字を `dangerouslySetInnerHTML` で表示しない。
- 文字数の上限のある入力欄は `components/LimitedInput.tsx` の `LimitedInput`・`LimitedTextarea`（伸びる欄は `GrowingTextarea` の `maxChars`）を使う。`maxLength` は UTF-16 で数えて絵文字を多く数えるので使わない（C-01）。文字数は部品の中で出し、各画面で文字数の行を作らない。上限の数は `validation.ts` などの定数に置き、09_バリデーションとサーバーの値にそろえる（D-143・D-145、画面の作り 17）。
- ダイアログ（D-143）：`<dialog>` は `showModal()` を直接呼ばず、`components/openModal.ts` の `openModal` で開く（ボタン・選択肢・入力欄でなくダイアログ自体にカーソルを置き、枠の線を出さない。Tab では最初の項目へ移れる）。ダイアログの中の部品に `autoFocus` を付けない。Esc は `openModal` がいちばん上のダイアログへ `cancel` として届けるので、画面では `onCancel` で受ける（ブラウザに任せると、Chrome は続けて止めた後の Esc で断りなく閉じ、画面が開き直せなくなる）。中の欄や一覧だけで受ける Esc は `preventDefault` する。Esc で閉じたら、`openModal` が開いた元のボタンへカーソルを戻す（D-297。画面ごとに書かない。「キャンセル」・外枠で閉じたときは動かさない。開いた元が消えるダイアログだけ、移す先を自分で決める。画面の作り 13）。画面に収める（D-188、利用者の指示）：`<dialog>` は `max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain` と `open:flex open:flex-col`（`flex` だけだと閉じていても表示される）にし、中の form・div は `flex min-h-0 flex-col`、長くなる一覧・候補・プレビューの欄だけを `min-h-0 overflow-y-auto overscroll-contain` にして、ボタンをいつも画面の中に見せる（欄の枠の線が切れないよう `-m-1 p-1` などで空ける）。それでも入りきらない画面では、ダイアログの中が動く。高さ480px未満（スマホの横向き）で一覧を縮めると見えなくなるダイアログ（「タグを選択」・SC-08）は、globals.css の `short:` で一覧の縮みと高さの固定を外し、ダイアログ全体を動かして下の操作を一覧の後ろに置く（D-263）。fieldset は Chrome で縮めた高さを中に伝えず一覧が動かせないので、縮める欄を包むときは `div role="group" aria-labelledby` にする。
- ダイアログの「×」（D-299）：入力・一覧のダイアログは、見出しの右に `components/DialogCloseButton.tsx` の「×」を置く（見出しと `flex items-start justify-between gap-3` の行で包む。見出しの行の高さは変わらない）。動きは下の「キャンセル」「閉じる」と同じにし（送信中は押せない）、下のボタンも残す。短い確認（`ConfirmDialog`）にも同じ形で置く（部品の中で出すので、画面ごとに書かない。D-301）。長押しのプレビュー（SC-05-14）には置かない。写真の調整（SC-12-13）だけは、「×」は Esc・外枠と同じく閉じるだけにする（「キャンセル」は写真を選び直す、D-237）。
- Enter・欄外保存は、IMEの変換確定や連打・blurの重なりで二重送信しない。連続入力のinputを保ち、次の下書きを消したり移動済みのフォーカスを奪ったりしない（D-73）。
- ログイン後の戻り先は同じサイト内だけにする。
- 招待リンクの文字（API-23 の応答・ログインの行き先・SC-04 の `invite` から取り出した値）を画面のパスへ入れるときは、`features/auth/nextPath.ts` の `invitePath` で形（32文字の英数字）を確かめる。会員登録（SC-03）は、ログイン（SC-02）から引き継いだ行き先が招待の画面のときだけ `invite_token` を送る（D-121）。
- 共同編集（D-119）：リストそのものの操作（リストを編集・公開・リンクで共有・招待・メンバーを外す・削除）は所有者にだけ出し、API-05・07 の `is_owner` で分ける。メンバーには中身の操作と「このリストから抜ける」（SC-05）を出す。共同編集中（メンバーがいる・招待リンクがある）は公開・リンクで共有を押せなくする。公開中の印もメンバーには出さない（Laravel がメンバーには `is_public` を false で返す、D-202）。

## 共通の部品（同じ機能を別々に作らない）

- 行の「…」は `components/RowMenu`、指の端末の左スワイプは `features/lists/SwipeDeleteRow`（ボタンは `swipeActionsOf` で「…」と同じ項目から作る）。SC-07・SC-20 とまとめて追加のプレビュー・写真の確認画面（SC-22）で共有し、片方だけ作り直さない（D-168・D-190、画面の作り 7・13）。
- 登録する前に直す一覧（まとめて追加のプレビュー SC-07-26 と、写真の確認画面 SC-22-7）は、`features/lists/` の `PreviewList`・`previewDraft.ts`・`useRowEscape.ts`・`RenameField` を共有する。並べ替え・スワイプ・「…」・Esc の動きはここだけに書き、行の中身・見た目・行に持たせる値だけを使う側（`PastePreviewList`・`pasteDraft.ts` と `ReviewList`・`reviewDraft.ts`）に書く。変えたら両方の画面を確かめる（画面の作り 7・20）。
- 項目を動かす先の判定は `itemSorting.ts` の `detectItemTarget`（SC-07 とプレビューで共通、画面の作り 12）。グループと未分類の並びは `features/lists/ungroupedPlacement.ts` の `listSections` で作る（未分類は `above_group_id` で、いちばん上・グループの間・いちばん下に置ける。最後にあると決めつけない、D-295、画面の作り 11）。グループは「…」・左スワイプの「グループにする」で作り、項目を重ねてグループにする動きは作らない（D-215）。
- 項目の名前の欄は `ItemNameField`（1行の `input` にしない）、メモの欄は `MemoField`（D-141・D-142、画面の作り 8）。
- チェック・名前とメモの編集・1件の削除の保存は、`features/lists/itemSaveQueue.ts` の `enqueueItemSave` で押した順に1つずつ送る（D-146・D-150・D-194、画面の作り 8）。
- 通信できないときのチェック（D-302）は `features/lists/unsentChecks.ts` に残し、通信が戻ったら同じ順番で1件ずつ送る。閉じても次に開いたときに送れるよう、端末にも覚える（D-303）。押した時点で `rememberPressedChecks`、返事が来たら `forgetPressedChecks` を呼ぶ。端末から戻すのは、サーバーが描いた内容を引き継いだ後（`useHydrating`・`onRestored`。引き継ぐ前に重ねると食い違う）。チェックを送る処理を足す・変えるときは、`clientApi` に `timeoutMs: CHECK_SAVE_TIMEOUT_MS` を付け、送る前に `hasUnsentChecks` を見て残したチェックの後ろへ並べ（`holdUnsentCheck`）、通信の失敗でも同じく残す。`waitForItemSaves` でチェックの保存を待つ処理（「いつもの」の追加・「取り消す」・チェックの履歴）は、先に `flushUnsentChecks` を呼ぶ。ほかの操作で Laravel のチェックが決まったとき（チェックを全部外す・API-34 で戻した項目）は `dropUnsentChecks` で手放す。読み直した内容を一覧へ入れるときは `reconcileUnsentChecks`・`withUnsentChecks` を通す（同じ状態になっていても手放さない。後から届いた自分のチェックを残すため）（画面の作り 8）。
- 通信できないときにリストを開く（D-304）：通信できない・5秒返事がないと、`public/sw.js` が開こうとした URL のまま静的な `/offline` を返し、`features/offline/OfflineScreen` が端末に覚えた内容から SC-05・SC-07・SC-20 を本物と同じ部品で出す。通信が戻ったら、部品が裏で読み直してその場で新しくする。守ること（画面の作り 19）：
  - SC-05・SC-07・SC-20 の `page.tsx` から部品へ渡すものを足す・変えたら、`features/offline/` と `lib/offlineContents.ts` の型にも足す。
  - 覚える中身を変えたら、招待・限定公開のリンクなどが入らないかを確かめ、プライバシーポリシー（SC-16）の「端末に保存するリストの内容」も直す。
  - Service Worker は開発サーバーでは入れない。確かめるときは `npm run build` と `npx next start` を使う。
  - `sw.js` をただ消しても、利用者の端末には残る。やめるときは、登録を外してキャッシュを消すだけの内容に替えて公開する。
- 「←」の行は `components/PinnedTopRow.tsx`、「←」と見出しだけの画面は `components/PageTopRow.tsx` で作る（D-154・D-193、画面の作り 10）。
- 押すと開いて1つだけ選ぶ小さなメニュー（並び順・カテゴリー）は `features/lists/ChoiceMenu`、SC-05・SC-21 の検索は `useOwnListSearch` と `OwnListSearchBar` で作る（D-206・D-210、画面の作り 15）。
- 画面の下に固定した帯を、指の端末で入力中に隠す判定は `lib/useTypingOnTouch.ts`（SC-05・SC-07、D-134・D-209）。
- チェック済みの表示の切り替えは `features/lists/ShowCheckedToggle` のアイコン（SC-07・SC-09・SC-20 で共有、D-139・D-231）。繰り返し利用の設定・↻ はやめ、前回のチェック（「今日」「n日前」、`lastChecked.ts`）は一度でもチェックした項目すべてに出す（D-264）。今日は `useTokyoDay` で数え、サーバーが描く画面（SC-07・SC-20）ではページが描いた日（`renderedDay`）を渡す（渡さないと、0時をまたいで開いたときに日数がサーバーの描いたまま残る。画面の作り 11）。「チェック済みを削除」はなく、選ぶ表示のリスト名の右に「チェック済みを選択」を置く（D-265）。
- 共同編集の人は `features/lists/MemberInitial`（頭文字の丸）で出す。色は API の `color` を `memberColor.ts` で globals.css の `member-1`〜`member-6` に当て、画面側で色を決めない（D-266）。SC-07・SC-20 の項目の行は丸だけの `MemberMark`（押すと吹き出しに「パパが追加・編集」「ママがチェック」）、リスト名の下は丸と表示名の `MemberLegend`（API-07 の `members`）、チェックの履歴は丸と表示名（D-268、画面の作り 8）。
- 「…」から開いたダイアログを閉じたら、開いた元の「…」へ戻す（`reopenMenu`・`components/menuFocus.ts` の `focusReopenedMenu`、D-189、画面の作り 13）。操作を終えて「…」のボタンへカーソルを戻すときは `focusMenuButton`、一覧のカード・行を消した後に次のカードへ移すときは `focusNextAfterRemoval` を使い、`focus()` を直接呼ばない（指・マウスでは移さない。Safari では指で押しただけでも枠が出る）。
- くり返し使うリスト（D-286）：チェックの履歴から出すもの（SC-08 の「いつもの」・買い足し候補・追加欄の候補・チェックの履歴の「普段は約n日ごと」）は、オンのリストだけに出す。オフのリストの追加欄の候補には、隠した項目だけを出す（`purchaseSuggestions.ts` の `hiddenToReturn`、D-290）。出すかは `features/lists/recurring.ts` の `isRecurringList`（API の `is_recurring`）で決め、カテゴリーの名前で機能を分けない（`ListDetail` が `usual` を渡すかどうかと、`purchases` で選ぶ候補で分け、中の部品はカテゴリーを見ない）。言葉だけはカテゴリーで変え、`reuseWords(カテゴリー名)` から取る（買い物は「買い足し候補」「最近買ったもの」「購入済みです。」、ほかは「そろそろやること」「最近チェックしたもの」「チェック済みです。」。D-287）。「買」「購入」「商品」を部品に直接書かない。SC-06 のスイッチ（`ListForm`、SC-06-10）は、押して選んだときだけ `is_recurring` を送る（押していない・押して元の向きへ戻した保存で、選んでいないリストを選んだことにしない。向きと選んだ値の決まりは `recurringBase`・`pressedRecurring`）。API-18 が初期設定を返さない間（`supportsRecurringSetting`。画面が先に新しくなった間）は、スイッチを出さない。チェックの履歴に渡す間隔も、オンのリストのときだけ渡す。SC-20 はリストごとに `ListDetail` を持つので、設定も言葉もリストごとに分かれる（画面の作り 11）。
- 追加欄の候補（D-277・D-290）は `features/lists/purchaseSuggestions.ts` と `PurchaseSuggestionList` で出す。戻すのは「いつもの」と同じ処理（API-34 の `item_ids`・`applyUnchecked`）を使い、別に作らない。足せたときは知らせも「元に戻す」も出さず、足せなかった理由だけを入力欄の上に出す（D-281、画面の作り 9）。画面の文は「戻す」と書かず「追加」にそろえる（「選んで追加」の知らせは `reuseNotice`）。戻すときは、画面が見ていた前回のチェックを `item_last_checked_ats` に添える（見た後に買われていた項目は Laravel が戻さず、`splitReturned` の `bought` に入る。D-280、画面の作り 11）。日時は幅を持たせずに比べるので、端末の時刻（保存の前のチェック）は送らない。チェックの保存を待ってから（`waitForItemSaves`）、`savedChecks.ts` の `savedCheckedAt` で保存できた日時に直して送る。画面だけでチェックを付ける処理を足すときは、保存できたときに `rememberSavedCheck` を、失敗したときに `rememberFailedCheck` を呼ぶ（保存できなかったチェックは戻す通信に入れない）。行が隠れるときに追加欄のカーソルを奪わない（未分類は行だけを見る、画面の作り 9）。
- くり返し使うリストで同じ名前の項目を見分ける・まとめる決まり（D-284）は `features/lists/sameItems.ts` にまとめ、「いつもの」・「最近買ったもの」（`usualShopping.ts`）と追加欄の候補（`purchaseSuggestions.ts`）で共有する。比べる形は `purchaseKey`、見分けのつかない同じ項目は `sameItemKey`（グループ・名前・メモ）、隣に寄せるのは `gatherSame`、1行にまとめるのは `mergeSameItems`。画面ごとに別の比べ方を作らない。まとめるのは表示だけで、項目・チェックの履歴は変えない（画面の作り 9・11）。
- 項目・グループを隠す機能の画面の言葉は「隠す」「再表示」「隠した項目・グループ」（D-292）。「非表示」は、SC-05 の「一覧から非表示」（D-238）にだけ使う。
- 隠した一覧（`HiddenEntriesButton`）の行は `features/lists/hiddenEntries.ts` の `hiddenRows` で作る。同じグループの隠した項目が2件以上なら、グループ名の見出しと「すべて再表示」にまとめる（API-98、D-294）。再表示したことにするのは、応答の `item_ids` にある項目だけ（画面の作り 8）。
- 隠した項目の再利用（D-285・D-293）：「いつもの」・「最近買ったもの」・買い足し候補・追加欄の候補に渡す項目は `features/lists/shownContents.ts` の `reusableItems`（隠したグループの中の項目も `is_hidden: true` にそろえて入れる）で作り、今日のリストにあるかは `isOnList` で決める（一覧に見えている分の `shownContents` とは別。画面ごとに絞り方を作らない）。買い足し候補だけは、隠したグループの中の項目を出さない（`usualShopping.ts`）。隠した印は `features/lists/HiddenMark`。戻すときは隠した項目として選んだものを API-34 の `unhide_item_ids` に添え、戻した項目・「元に戻す」で戻す状態は応答の `reused_items`（Laravel が見た戻す前の状態）で決める（画面が見ていた状態は古いかもしれないので使わない。画面の作り 11）。隠したグループを再表示したかも、応答の `reopened_groups` で決め、取り消すときは `reopened_group` に添える（取り消せたかは `undoableReuses.ts` の `isReuseUndone` で判定する）。
- 「いつもの」から追加した項目の「取り消す」（D-289）：「追加済み」の行に出す。戻す前の状態は `features/lists/undoableReuses.ts` に、アプリを開いている間だけメモリで持つ（保存しない）。戻し方は画面下の「元に戻す」（D-271）と同じ API-11 の `undo_reuse` で、別に作らない。追加欄の候補から足した項目には出さない（D-281。画面の作り 11）。
- 買い足し候補（D-278）の判定・並び・「約n日ごと」の表示は `features/lists/restock.ts` にまとめ、`usualShopping.ts` が「いつもの」に入れる。前回からの日数は `lastChecked.ts` の `daysSinceChecked`、同じ商品の判定は `sameItems.ts` の `sameLabelKey`（名前とメモ。グループは見ない、D-284）を使い、別に作らない。普段の購入間隔は API の `purchase_interval_days` を使い、画面では計算しない（画面の作り 11）。
- リストの上の買い足し候補の行（SC-07-30、D-279）は `features/lists/RestockBarRow`。候補は「いつもの」の買い足し候補（`usualShopping.ts` の `restockOf`。20件まで）を `ListDetail` で1回だけ選び、行と「いつもの」で同じものを使う（行のために別の計算を作らない）。行にだけ出さないもの（隠した項目・「×」で見送った項目）は、20件に絞った後に `features/lists/restockBar.ts` の `restockBarCandidates` で除く（行の候補が、いつも「いつもの」の中にあるように）。見送りと「…」の「買い足し候補を上に表示」は `useRestockBar.ts` で端末に覚え、通信しない（項目・チェック・履歴・リストの更新日時・ほかのメンバーの画面を変えない）。鍵は API-07 の `viewer_id`（見ている本人のID）で利用者ごとに分ける。見送りは「見送ったときの前回のチェック」で覚え、それより新しいチェックが付くまで出さない（日時は `savedChecks.ts` の `savedCheckedAt` で保存できた値に直す）。SC-07 だけに出し、SC-20 には出さない。名前を何件出すかは幅を測らず CSS（`restock-fit`）で決める。ページを読み込んだ直後は、`restockBarScript` が React より先に印を付け（見送った候補を一瞬も出さない）、候補はサーバーが描いた日（`renderedDay`）で選んでから端末の今日に切り替える（画面の作り 11）。
- チェックの履歴（SC-07-28）は `features/lists/CheckHistoryDialog` を SC-07・SC-08・SC-20 で共有する。行の「…」は「履歴を削除」だけで、消しても項目のチェックは変えない（D-288）。出すかは API-91 の `can_delete` に従う（画面で権限を決めない）。消す履歴は API-91 の `id` で送り、保存できてから行を消す。消した後の項目（API-97 の応答）は `ListDetail` の `applyHistoryChange` で一覧へ入れ、読み直さない（D-283、画面の作り 8）。
- 写真の読み取り（SC-22、D-305・D-306・D-311）は `features/photo-reading/`。入口（SC-06-11・SC-08-9）は API-04・07 の `can_use_ai` が true のときだけ出し、リストの編集とまとめ表示（SC-20）には出さない。送る前の説明（SC-22-2）を「写真は外部へ送りません」にするのは、`is_fake_ai` が true のときだけ。確認画面で選ぶ印は、済んだように見えないよう「✓」にせず、`ReviewList` の点の丸（`IncludeMark`）を使う（D-312）。写真と読み取った内容は useState だけに持ち、localStorage・Cache Storage・URL に入れない。写真の読み込みと JPEG 作りは `lib/photoFile.ts` を写真の設定（SC-12-13）と共有し、別に作らない。写真の中の同じ項目は `sameItems.ts` の `sameItemKey`、リストにある同じ項目は `sameLabelKey`（名前とメモ）で比べる。印と、選んだ行で今ある項目を使うかは `reviewMarks.ts` の `planOf` だけで決め、行に出す文と送る中身の両方に使う（選んだ順番で変わらないよう、確認画面の中身とリストの今の状態だけから決める。D-307）。選ぶ・外す・登録する中身の決まりは `reviewDraft.ts` に、面の切り替えと「くわしく読む」の結果の扱い（やめた・失敗したら前の結果に戻す）は `readingStep.ts` にまとめる。確認画面（`ReviewDialog`）は流れを開いてから読み込むので、型のほかは直接 import しない（写真を使わない人の画面を重くしない。画面の作り 20）。
- 別の画面へ移った後に出す結果（SC-11 の公開リストの削除、公開リストのコピー、SC-20 のまとめ表示の削除）は、移った先の画面下に出す（`features/lists/carriedNotice.ts`。SC-05・SC-07・SC-10・SC-21 が最初の値として読む、D-230・D-256、画面の作り 16）。URL に付けた一度だけの印（`?verified=1`）は、出した後に `lib/dropSearchParam.ts` で外し、使い回した画面（D-148）では同じ renderId で出し直さない（D-256）。

## 壊しやすい所

- キーボードが出ている間の画面の位置は、iPhone とほかの端末で座標の決まりが違う。入力中の欄を動かすのは `lib/keepAboveKeyboard.ts` の1回だけにし、ほかの `scrollIntoView` と続けて動かさない。`visualViewport.offsetTop` を足すかどうかは `lib/screenKeyboard.ts` の決まり（`rectsFollowVisibleAreaHere`）に合わせる（画面の作り 9）。
- 項目を動かしている間の一覧は Chrome の scroll anchoring を切る（`[overflow-anchor:none]`）。切らないと移す・戻すが止まらず、描き直しの上限を超えてエラー画面になる（画面の作り 7・12・14）。
- SC-09 で項目を動かす間は、位置の変わった欄・項目を `useDragMotion` でなめらかに動かす（D-227）。置く位置の判定やつかんだ項目の位置は、`getBoundingClientRect` をそのまま使わず、動きの途中のずれを除いて測る（`chipPlacement.ts` の `settledRect`・`motionShift`、`GroupingEditor.tsx` の `DRAG_MEASURING`）。除かないと、動いている間にすき間が行き来し、離したときに浮かぶ名前が前の位置へ降りる（画面の作り 14）。
- `<input type="file">` をダイアログの中に置くときは、欄の `cancel` を外側へ伝えない（`PhotoSourceDialog.tsx` の `PhotoInput`）。写真を選ばずに戻ったときの合図で、Esc と同じくダイアログが閉じてしまう（画面の作り 20）。
- SC-07のドラッグ中は、並び順・所属の仮表示を保存済みデータと分ける。移動先は周りの行がずれてできるすき間だけで示し、黒枠・点線の枠で囲わない（D-216）。離して変更が確定したときだけAPI-19へ1回送る。Esc・対象外・変更なしでは送らず、通信で届いた追加や更新を失わない（D-95・D-98）。グループの見出しを動かす間はDragOverlayを外す（置いたままだと離したときに一度消える）。

## 機能ごとの作り（docs/画面の作り.md）

1. データの持ち方・画面の使い回し・「←」の戻り方
2. まとめ表示（SC-20）・分割表示
3. 文字の大きさ
4. 開き直したときの画面
5. 写真・リンクを送る
6. テキストでコピー
7. 貼り付けてまとめて追加（SC-07-26）
8. SC-07 の項目の行と保存（チェック・追加・編集・削除・メモ・チェックした人）
9. SC-07 の追加欄とキーボード
10. 上に残す「←」の行と「＋」
11. SC-07 のグループ（種類・チェック済みを表示・隠す・保存したグループ）
12. SC-07 のドラッグ（区切りの境目）
13. SC-07 の「…」・左スワイプ・「項目を整理」の入口
14. 項目を整理（SC-09）
15. 自分のリスト一覧（SC-05）の並び順・招待中の印・検索・公開リストの帯・長押しのプレビュー
16. 公開
17. 文字数の上限
18. メール認証（SC-04）
19. 通信できないときにリストを開く
20. 写真からリストを作る（SC-22）

## 命名

- コンポーネント `ItemRow.tsx`、フック `useXxx.ts`、その他 camelCase、URLのフォルダは小文字とハイフン、定数 `MAX_ITEMS`。
- 置き場所：複数画面の部品は `src/components/`、機能ごとは `src/features/`（lists・grouping・saved-items・auth・combined-views・photo-reading）。

## 品質管理

- `eslint.config.mjs` は生成されたまま使う。独自ルールを足さない。
- Prettier は設定ファイルを作らず既定のまま使う。
- テストは `node --test`。ほかのコードを読み込むファイルを試すときは、`tests/resolveSource.mjs` を先に import し、`await import()` で読む。テストライブラリ（Vitestなど）は相談してから追加する。
