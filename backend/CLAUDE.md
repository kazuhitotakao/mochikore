# backend（Laravel 13 / PHP 8.4 / MySQL 8.4）

全体のルールはルートの `CLAUDE.md`、理由と例は `docs/開発規約.md` の第2章を見る。
Laravel Boost などの新しいパッケージは、確認してから入れる。

## 役割の分け方

| 場所 | 書くこと | 書かないこと |
|---|---|---|
| FormRequest | 入力の形・長さ | 件数の上限、本人確認 |
| Controller | 認可 → 処理の呼び出し → 応答 | 業務ルール、トランザクション |
| Service | ロック、上限、`grouping_revision`、複数テーブルの更新 | Request・Response |
| Policy | 本人のもの・共同編集のメンバーかの判定 | 入力チェック |
| Model | リレーション、型変換 | 業務の手順 |
| Resource | 返す項目 | 取得処理 |

- Service は必要なときだけ作る。単純な1件の取得・更新は Controller から Model を直接使う。
- Repository 層は作らない。
- 追加してよいディレクトリは `app/Enums`、`app/Services`、`app/Exceptions` だけ。

## 入力と応答

- `$request->all()` を使わず、`validated()` だけを渡す。
- FormRequest の `authorize()` は `true` のまま。認可は Controller の `Gate::authorize()` で行う。
- 入力条件は `09_バリデーション` の対象行・J列のセルメモ・共通C-01〜08、送受信の形は `06_API詳細` に合わせる。API-11 で `group_id` を受け取らない。
- 入力エラーの文言は `lang/ja/validation.php` に日本語で用意する。
- メールアドレスを受け取る FormRequest は `NormalizesEmail` の `normalizeEmail()` と `emailRules()` を使う（V-01）。`email:rfc` だけだと、メールを送る部品が受け取らないアドレスも通り、登録だけ済んで確認メールを送れない。
- 応答は Resource で返し、Model をそのまま返さない。公開用は別の Resource にする。
- 名前（リスト名・持ち物名・グループ名・よく使う項目・よく使うグループ・まとめ表示の名前）と公開リストの検索のキーワードは `max:100`、DBの列は VARCHAR(100)（公開の写しも同じ、D-143）。上限を変えるときは FormRequest・`lang/ja/validation.php`・テスト・migration と、frontend の定数をそろえる。
- 持ち物のメモ（`memo`、D-141・V-33）は説明文と同じ扱い：`NormalizesListText::normalizeLineBreaks('memo')` で CRLF・CR を LF にし、`nullable|string|max:200`。API-11 では送られた空欄・null で消し、省略は変えない。メモを変えたら名前と同じく親の `updated_at` だけを新しくし、`grouping_revision` は増やさない。持ち物を写す処理（公開の写し `PublicListService::writeSnapshot`・複製とコピー `PackingListService::copyLocked`・コピーと取り込み `ItemTransferService`）はメモも写す。よく使う項目には写さない。
- 公開APIは、表示を選んだ一般公開のリストに現在の表示名だけを返す（D-32）。写真・メール・利用者IDと `is_checked`・`last_checked_at`・`previous_checked_at`・`purchase_interval_days`・`checked_by`・`edited_by` は返さない（D-122・D-130・D-223・D-278）。限定公開のリンク（API-48）には表示名も返さない。項目の `is_repeating` はどの API も返さない（D-264）。`share_token` は本人用の API-07 だけに返す（D-114）。
- 公開（D-196）：API-15〜17・26・53は独立した公開IDで写しを読む。元のリストを削除しても写しは残る。API-14で作成し、本人がAPI-82で削除する。利用者の指示で復活した API-73 は本人の公開内容を差し替え、公開IDと初回公開日を維持する（D-136）。API-05の限定公開マークには `has_share_link` だけを返す。API-22の退会時は本人の公開内容を残すか削除するかを選ぶ。限定公開のリンク（API-48・49・54）は元のリストを使う。本人の公開リストは100件まで（`PublicList::MAX_PER_USER`、422 `public_list_limit_reached`、D-200）で、元のリストを消した公開も数える。数を増やさない送り直し（API-14）・API-73 では見ない。公開内容を削除すると、その通報も一緒に消す（D-199）。
- いいね・コピーした人（D-203）：`public_list_likes`・`public_list_copies` に公開内容ごと1人1行（UNIQUE、`insertOrIgnore`）。公開内容を消すと一緒に消え、退会した人の行は `user_id` を NULL にして数を残す。いいね（API-84・85）は `PublicReactionService` で公開内容を `listed()` で読み直してロックし、送り直しても1人1回。自分の公開内容へのいいねは 422（`errors._form`）。コピーした人は API-17 が成功したときだけ `recordCopyLocked` で記録し、本人は数えず、コピー先を消しても減らさない。よくコピーされている順（D-117）もこの数で並べる。数は `withReactionCounts()` で一覧と一緒に数え、誰がしたかは返さない。
- 公開リスト一覧（API-15）の `meta`（D-207・D-208）：`category_counts` は公開リストが全体で100件以上のときだけ、カテゴリーごとの件数を返す（少なければ null）。`sort` は使った並び順。選んでいないときは、3人以上にコピーされた公開リストが20件以上ならよくコピーされている順、それまでは新しい順にする。どちらも `listed()` の全体で数え、検索の条件とは合わせない。境目の数は `PublicList` の定数。
- タグ（D-82）：一般公開の写し（`public_lists`）にだけ付け、`public_list_tags` に順番つきで持つ（5個・1タグ20文字、空白・改行・「#」は不可、V-45・V-46。定数は `Tag`）。付けるのは API-14 と本人の API-96 だけで、API-73 では変えない。同じタグは `Tag::normalize`（全角半角・大小・ひらがなカタカナをそろえる。intl は使わない）で見分け、表示は最初に登録された書き方。初期タグとカテゴリーごとのおすすめ（`category_tags`）は TagSeeder だけが書き、毎回作り直す。TagSeeder は CategorySeeder の最後から呼ぶ（公開先の pre-deploy は CategorySeeder だけを流すため）。人気タグは、同じカテゴリーの `listed()` で5人以上が使うタグ。「タグを選択」のおすすめ（API-94）は、カテゴリー関連が20件まで、共通タグは人気とそのカテゴリーの表を件数で切らない。API-15 の `meta.suggested_tags` は8件。入力の候補（API-95）は初期タグと `listed()` のタグだけから出し、重なりの判定は DB のすべてのタグで行う。
- API-07 は、見ている本人の利用者ID（`viewer_id`）だけを返す（D-279。画面が、リストの上の買い足し候補の行の見送りと表示の設定を、端末に利用者ごとに覚えるための鍵）。所有者・ほかのメンバーのIDは返さない（D-119）。見送りと設定はサーバーに持たない。
- 共同編集（D-119）：`share_token`・`invite_token` は所有者にだけ返す。公開中（`is_public`・`public_updated_at`）も所有者にだけ返し、メンバーには false・null にする（API-05・07 と、`is_public` を返す API-12・38・51・52、D-202）。一覧（API-05）は、招待リンクの文字ではなく、所有者のリストに有効な招待リンクがあるかの真偽（`is_inviting`、`hasValidInvite()`）だけを返す（D-138）。メンバーどうしには表示名（`display_name`）だけを返し、メールアドレス・利用者のIDを返さない。一般公開への表示名の掲載は公開リストごとの設定で決める（D-32）。
- 招待リンクから会員登録した人の招待（`users.pending_invite_token`、D-121）は、本人の情報（UserResource）に返さない。メール認証（API-23）が済んだときに1回だけ返して消し、その招待が今も使えるときだけ返す。会員登録（API-01）では、招待が使えるかを確かめない（登録を止めない）。
- メール認証（API-23、D-137）は `auth:sanctum` の外に置き、ログインしていなくても認証する。本人はリンクの id・hash（署名・期限は `signed:relative`）で決め、ログインしている人（`$request->user()`）は使わない。数字でない id は探す前に `link_invalid`、本人がいない・アドレスが変わったときも `link_invalid`。
- 項目名は snake_case のまま（D-55）。返すものがなければ `response()->noContent()`（D-62）。
- 繰り返し利用の設定はやめた（D-264）。`is_repeating` の列（`packing_list_items`・`public_list_items`・`saved_group_items`）は残すが、読み書きせず、API でも返さない。移動は同じ行を動かすので列の値もチェック日時も残り、複製・コピー・取り込み・公開の写しには写さない。開いたままの旧画面のために、API-11 の `is_repeating` は形だけ確かめて使わず（V-43）、API-90（`POST /api/groups/{group}/repeat-items`）は何も変えずに中の項目のIDを返す。API-38 の `checked_only` も旧画面用で、画面の「チェック済みを削除」はなくした（D-265）。受けたら、親リストのロック中に全部がチェック済みで表示中か確かめ、対象外が含まれればまとめて断る。
- 項目・グループを隠す機能（D-250。画面の言葉は D-292 で「隠す」「再表示」に変えた）は `is_hidden` として API-11・44 で更新する（V-44、JSON の true・false だけ）。チェックと同じくみんなで共通で、版（`grouping_revision`）・更新日時は変えない。隠したグループの中の項目も隠れたものとして扱い、見えている分は `shown()` スコープで絞る：API-05 の未チェックの数、公開（API-14・73）、限定公開（API-48・49・54）、チェック済みを削除（API-42）。自分の複製（API-50）は隠したまま写し、全部削除・グループ整理（API-30）では消さない。空のグループのチェックは見えている項目だけで判断し、項目を戻したら外す（D-106）。くり返し使うリスト（D-286）の「いつもの」と、追加欄の候補（オフのリストでも隠した項目だけ出す、D-290）から戻すとき（API-34 の `unhide_item_ids`）だけは、API-34 でも再表示する（D-285・D-293）。新しい項目を足す先のグループが隠れているとき、API-34・74 は再表示しない（足した項目も隠れる）が、写真から足す API-101 は再表示して足す（D-307）。
- 隠した項目をグループごとにまとめて再表示する API-98（`POST /api/groups/{group}/unhide-items`、V-49、D-294）は、`PackingListItemService::unhideInGroup` が親リストをロックし、画面が見ていた `item_ids` だけを `is_hidden: false` にする。画面が知らない、後からほかのメンバーが隠した項目は出さない。先に消された・ほかのグループへ移された項目は飛ばし、残りを再表示する（全体を断らない）。グループごと隠されていたら何も変えない。応答の `item_ids` は、送った項目のうち今そのグループに見えているもの（画面はこれだけを再表示したことにする）。版・更新日時・`edited_by`・チェック・履歴・順番は変えない。
- くり返し使うリスト（D-286）：`packing_lists.is_recurring` は NULL（選んでいない。カテゴリーの初期設定に従う）・true・false。今の設定は列を直接読まず `PackingList::isRecurring()` で読む（初期設定は `Category::isRecurringByDefault()`。買い物だけオン）。API-06・08・100 は `is_recurring` を JSON の true・false だけで受け取り（V-48）、省略したら列を変えない（NULL を true・false にしない。null を送るのは 422）。変えられるのは所有者だけで（API-08 の `update`。メンバーは 404）、ほかの項目と同じく親の `updated_at` を新しくして `NotifyListChange` で知らせる。リスト本体の応答（`PackingListResource`。API-06〜08・17・49・50・100）は `is_recurring`（今の設定）と `is_recurring_chosen`（選んだものか）を返し、API-18 は `is_recurring_default` を返す。一覧（API-05）・公開API・限定公開のリンクには返さない。引き継ぐのは自分の複製（API-50。メンバーの複製も）だけで、列の値を NULL も含めてそのまま写す。項目のコピー・移動で作る新しいリスト（API-51・52）、公開リスト・リンクからのコピー（API-17・49）と取り込みで作る新しいリスト（API-53・54）は NULL で始める。既存のリストへのコピー・移動・取り込みでは、移し先の設定を変えない。設定で変えるのは、普段の間隔の計算（`PurchaseIntervalService`）と、写真から足す API-101 の `item_ids`（オフなら、見えているチェック済みの項目を変えない、D-307）だけ。チェック・履歴の記録と、API-34 の `item_ids`（オフのリストの追加欄の候補（D-290）と、オフにした後の古い画面からの「追加」も受ける）・API-11・37・91・97 は設定を見ない。オフにしても履歴は消さない。
- Resource の `data`・`links`・`meta` の形は変えない（D-53）。

## エラー

- エラーは必ず `message` と `code` を返す。25種類のコードは `App\Enums\ApiErrorCode` にまとめ、`App\Exceptions\ApiException` で返す。
- 標準の例外は `bootstrap/app.php` で変換する：入力エラー 422 `validation_error`、未ログイン 401 `unauthenticated`、回数制限 429 `too_many_requests` と `retry_after`、署名付きリンクの403 は 422 `link_invalid`、想定外 500 `server_error`（詳細は返さない）。
- メール未認証の403は、標準の `verified` ではなく ApiException を投げる自作ミドルウェアで返す。

## 権限

- 権限は Laravel で判定する。画面で隠すだけにしない。
- 他人のリストと存在しないリストは同じ 404 にする（D-43）。Policy では `Response::denyAsNotFound()` を使う。
- 共同編集（D-119）：中身（持ち物・グループ）の操作は `editContents`、内容を見る・複製するのは `view` で、所有者とメンバーに許す。リストそのものの操作（API-08・公開・リンクで共有・招待・メンバーを外す）は `update`、削除は `delete` で、所有者だけに許す。メンバーが所有者だけの操作を呼んだときも 404。
- 共同編集中（メンバーがいる・有効な招待リンクがある）の内容は新たに公開・リンクで共有できない。限定公開リンクがある元リストは招待できない。公開内容がすでにあっても元リストは招待できる。条件はリストをロックして確かめる（D-119・D-196）。
- 持ち物を足す回数（D-97）は、`$list->user_id` ではなく操作した本人で数える（D-119）。
- まとめ表示（`combined_views`、D-124）は本人だけのもの。API-65〜69 は `CombinedViewPolicy` の `manage` で本人に限り、ほかの人（同じリストのメンバー・所有者を含む）は 404。入れられるのは本人が見られるリスト（所有者かメンバー）だけで、見られないリストは存在を区別しない同じ 422 にする。中身の操作は今までのリストのAPIとリストごとの権限で行い、まとめ表示用の持ち物のAPIは作らない。共同編集から外されたとき（API-59）と、抜けた行を整理で消すとき（API-60、D-260）は `CombinedViewService::forgetList` で本人のまとめ表示から外し、読むときも `accessibleBy` で絞る。リストのAPI・配信にまとめ表示の情報を入れず、まとめ表示のルートに `NotifyListChange` を付けない。

## 共同編集の配信（F-35・D-119）

- 配信するのは「変わった」という合図だけ。持ち物の名前などの中身を配信に載せない。画面は API-07・29 で読み直す。
- 配信は `App\Services\ListChangeNotifier` から行う（`app/Events` は作らない）。キューは使わず、保存の後にその場で送る。失敗しても保存は成功のままにし、例外は `report()` する。
- リストの中身・リストそのもの・メンバーを変えるルートを足したら、`routes/api.php` で `NotifyListChange` を付ける。メンバーがいるリストだけに配信し、操作した本人（`X-Socket-ID`）は配信先から外す。読むだけのルートと、元のリストを変えない複製には付けない。
- チャンネルの認可は API-63（`/api/realtime/auth`）だけ。Laravel 標準の `/broadcasting/auth`（`Broadcast::routes()`・`withBroadcasting()`）は置かない。聞けるのは所有者とメンバーだけで、それ以外は 404。
- 配信先（`BROADCAST_CONNECTION`）は、開発が `reverb`、公開先が同じ方式の外部サービスの `pusher`（D-119）。`ListChangeNotifier` は既定の接続へ送るので、接続ごとにコードを分けない。
- テストは配信先が `null`（`phpunit.xml`）。配信の呼び出しは `ListChangeNotifier` を差し替えて確かめ、実際の Reverb・Pusher へは送らない。

## メール

- 送り方（`MAIL_MAILER`）は、開発が `log`、テストが `array`、公開先が `brevo`（Brevo の HTTPS の API、`BREVO_API_KEY`）。公開先の Railway（Hobby）は SMTP で外へ送れないので、`smtp` にしない（D-15）。

## Eloquent

- Model の設定は `#[Fillable]` など、生成時と同じ書き方にする。
- 一覧は `with()`・`withCount()` で読み、N+1 を防ぐ。開発中は `Model::preventLazyLoading()` を有効にする。
- `$touches` を使わない。親の更新は Service で明示する（D-25。チェックだけでは親の日時を変えない）。
- 持ち物の構造を変える処理（追加・削除・復元・並べ替え・グループ変更）は、親リストを `lockForUpdate()` してトランザクション内で行い、`grouping_revision` を増やす（D-59）。グループ名の変更（API-44）もグループ変更として増やす（D-109）。チェックと持ち物の名前変更では増やさない。
- グループ整理の保存（API-30）は、`item_ids` を送ったときだけ全体の順番も置き換える（D-180）。条件と文は API-19 と同じ（全有効持ち物を1件ずつ、V-10）で、書き込みは `PackingListItemService::writeOrder` を API-19 と共有する（1から振り直し、削除済みは null、D-31）。今と同じ順番なら変えたことにせず、省略したときは順番を変えない。
- グループ整理で足した項目（API-30 の `new_items`、D-183）は `key`・`name`（V-08）・`group_key` で受け取り、`item_ids` には数字のIDの代わりにその `key`（文字）を入れる（`new_items` を送るときは `item_ids` 必須）。足した件数は追加の回数（D-97、操作した本人）と安全上限に数える。作るときの `sort_order` は `item_ids` の中の位置にして、その番号で作った項目のIDを読み戻す（親リストをロックしているので、ほかの追加は混ざらない）。チェックなし・メモなしで作り、空だったグループの印（D-106）は外す。
- グループ整理で消した項目（API-30 の `deleted_item_ids`、D-186）は、このリストの削除していない項目のIDだけ。`assignments`・`item_ids` には入れず（残りの項目を1件ずつ）、SC-07 の削除と同じく一時削除にする（D-35）。順番は消した項目を除いた今の順番と比べ、変わったときだけ振り直す（消すだけでは詰めない、D-31）。安全上限は消す分を引いて数え、追加の回数（D-97）には関係しない。
- API-25 のルートには `withTrashed()` を付ける。
- リスト（`packing_lists`）と共同編集のメンバー（`packing_list_members`）は SoftDeletes（D-260）。削除・抜けた行は毎日0時の整理まで残るので、`DB::table` などモデルを通さずに読むときは `deleted_at` を見る。Builder の `->forceDelete()` は一時削除の条件を付けずに消す（削除済みの行も消える）ので、テストで行を消すときは `whereNull('deleted_at')` を付ける。削除したリストを戻すルート（API-92）には `withTrashed()` を付ける。所有者が外す（API-59）ときはその行を、招待で入り直すときは前に抜けた行を、`forceDelete()` ですぐ消す（戻せない）。
- 項目とグループの切り替え（D-166）：項目をグループにする API-75 は、項目を一時削除して空のグループを作る（名前の条件は `GroupingService::ensureGroupCanBeNamed`）。グループを項目にする API-76 は項目が1件増えるので、追加の回数（D-97）に1件として数え、安全上限も確かめる。中の項目は所属と順番（間を保ってずらす）だけを変え、チェック・日時は変えない。どちらも本文は受け取らない（`NoBodyRequest`）。
- 未分類の項目の置き場所（`packing_list_items.above_group_id`、D-295）：どのグループのすぐ上に置いたか。NULL は全部のグループの下（新しく足す項目はいつもここ）。グループの中の項目では必ず NULL にする（`group_id` と一緒に送られたら422）。変えるのは API-19 の `move.above_group_id`、API-36 の `placements`（見出しが越えた項目だけ）、API-30 の `above_group_key`（省略は今のまま。旧画面も保存できる）。グループを消す・項目にする処理は、消す前に `UngroupedPlacementService::releaseGroups` で次のグループの上へ付け替え（一時削除の項目も）、項目・グループの順番か置き場所を変えた後は `arrange` で未分類の番号を画面の上から下への順にそろえる（どちらも親リストのロックの中）。グループの間の項目をグループにしたら（API-75）その場所に作り、グループを項目にしたら（API-76）いちばん下に置く。複製・コピー・公開の写し（`public_list_items.above_group_id`）は場所も写し、ほかのリストへの移動・項目のコピー・取り込みでは写さない。隠したグループを出さない公開・限定公開では `withoutHiddenGroups` で次に見えるグループの上に直して返す。
- よく使うグループの中の項目（`saved_group_items`・`SavedGroupItem`、D-172）：名前と順番だけを持ち、リストの持ち物とはつながらない（チェック・メモは覚えない。1つに200件まで、`SavedGroup::MAX_ITEMS`）。API-40 は `items` を送ったときだけ中を丸ごと置き換え（`[]` なら空にする）、省略したとき（グループ整理 SC-09 からの保存）は変えない。API-39・40 は中の項目の名前を `items` で返すので、`with(['category', 'items'])` で読む。よく使うグループからの追加（API-34 の `saved_group_ids`）は、貼り付けてまとめて追加（API-74）と同じ `PackingListItemService::insertWithGroups` で入れ、同じ名前のグループがあればその最後に足す（グループの種類は変えない）。グループが20個を超えるときは、選び直しではなく `errors._form` の「グループは20個までです。」で422にする。
- グループの `check_mode` は旧クライアントとの互換用。API-30・40・44 に `repeat` が来たら、中の項目は変えずに `check_mode` を `normal` で保存する（リストのグループ・よく使うグループとも `repeat` を残さない、D-248・D-264）。API-39・40 の `repeating_item_indexes` は受け取るが使わず、返さない。項目のチェックは、日付が変わったり所属が変わったりしても保持し、利用者の操作で外す（D-122）。
- チェックを付けた日時（`last_checked_at`）は、付けたときだけ記録し、外しても残す。付けてから1分以内（`PackingListItem::CHECK_CORRECTION_SECONDS`）に1件ずつ（API-11）外したときだけ、押し間違いとして `previous_checked_at` へ戻す。そのとき1つ前（`previous_checked_at`・`previous_checked_by`）は空にせず、`CheckHistoryService::forget` が履歴から入れ直す（2回以上チェックしたかの判定を保つため、D-270）。経過はサーバーの時刻で数える（共同編集でも同じ）。まとめて外す API-37（見出しのチェック）と API-13（チェックを全部外す）は、時間に関係なく残す（D-122）。1件ずつ（API-11）外した日時は `unchecked_at` に入れ、それから1分以内に1件ずつ付け直したら、外したのを取り消したとみなして前の記録（日時と人）を残す（履歴を全部消した項目は、残す記録がないので新しく記録する、D-288）。付け直した・まとめて付けた・まとめて外した・付け間違いを取り消した・「いつもの」などで戻した（API-34 の `item_ids`、D-272）ときは `unchecked_at` を空に戻す（D-245）。
- チェックを付けた人（`checked_by`、D-130）は `last_checked_at` と組で持つ。貼り付けてまとめて追加（API-74）でチェック済みで足す項目も、今付けたものとして日時と本人を入れる（前回の値はない、D-163）。付けたとき（API-11・37）に1つ前を `previous_checked_by` へ写して操作した本人を入れ、外しても残す。1件ずつ（API-11）1分以内に外したときだけ、日時と一緒に `previous_checked_by` へ戻す。付いたままの送り直し・名前の変更では変えない。API-07 と、チェック・名前・メモを変える応答や項目を足す応答（API-10・11・34・37・74・76）だけが、メンバーがいるリストで今の所有者・メンバーが付けた持ち物に `display_name` と `color` を返す（自分の分も返す。利用者のIDは返さない、D-119）。リストは `loadMemberNames()` で読み、`PackingListItemResource::withMemberNames()` に渡す。`color`（0〜5、D-266）は表示名に添える丸の色の番号で、`PackingListItemResource::memberColors()` が決める。利用者のIDを色の数（`PackingList::MEMBER_COLORS`）で割った余りから始め、同じリストで重なったらIDの小さい順に次の番号へずらす。DBには持たない。同じ顔ぶれなら所有者が誰でも同じ色になり、7人目からは重なる。API-07 は、リスト名の下に出す所有者とメンバー全員を `members`（`display_name` と `color`。所有者が先、あとは参加した順。自分も入る。個人用のリストでは空）でも返す（D-268。`PackingListItemResource::memberNames()` の並びをそのまま使う）。
- 「いつもの」（D-270）：API-07 と項目の応答は `previous_checked_at`（1つ前のチェック。2回目から入る）も返し、画面はこれがある項目を、くり返し使うリスト（D-286）の SC-08「いつもの」に出す（ない項目のうち、1回チェックしたものは、その下の「最近買ったもの」〈買い物以外のリストでは「最近チェックしたもの」、D-287〉に出す、D-273。どちらも画面で分けるだけで、API は同じ）。API-34 の `item_ids`（このリストの項目、`PackingListItem::MAX_PER_LIST` 個まで。ほかのリストの項目が1つでもあれば `item_ids` の422）は、チェック済みならチェックを外し、外した項目を `unchecked_items` で返す（`saved_item_ids`・`saved_group_ids` と一緒に送れる。`item_ids` だけなら `saved_item_ids` はいらない）。外すときは `unchecked_at` を空のままにし（戻した後のチェックは、時間に関係なく新しい購入として記録する。1分以内の付け直しにしない、D-272）、`edited_by` を戻した人にする。画面の「元に戻す」（D-271）と「追加済み」の行の「取り消す」（D-289）は API-11 に `is_checked: true` と `undo_reuse: true`（V-09 と同じく JSON の true・false だけ。true は `is_checked: true` と一緒のときだけ）を送り、日時・付けた人・履歴を変えずにチェックだけ戻す。取り消せるのは、戻した本人が、戻した直後のままの項目（外れている・`unchecked_at` が空・`edited_by` が本人、`PackingListItemService::canUndoReuse`）を取り消すときだけ。ほかのメンバーが先に変えていたら、チェックを付けず、新しい購入としても記録せずに今の項目を200で返す。前回・履歴・名前・メモ・グループ・順番、版（`grouping_revision`）・親の更新日時は変えない。戻すだけなら `base_revision` を比べず、追加の回数（D-97）にも数えない。画面が見た後に買われていた項目は戻さない（D-280）：API-34 は `item_last_checked_ats`（`item_ids` と同じ順・同じ数。API が返した UTC の日時の文字か null。省略は旧画面で、比べない）を受け取り、親リストをロックした中で、今の `last_checked_at` がそれより新しい項目だけ、チェックを外さない。比べるのは API が返した日時どうしなので、幅を持たせずそのまま比べる（幅があると、戻してすぐ買い直した分を戻してしまう）。画面は、自分のチェックの保存を待ってから、保存できた日時を送る。ほかの項目と `saved_item_ids`・`saved_group_ids` の追加はそのまま行い、全体を断らない。`unchecked_items` には送った ID のすべてを返し、戻さなかった項目は `is_checked` が true のまま入る。
- 隠した項目の再利用（D-285）：API-34 の `unhide_item_ids`（`item_ids` の一部。画面が隠した項目と見ていて、再表示して戻す項目。省略・null は `[]`、`item_ids` にない ID は422）を受け取り、`PackingListItemService::uncheckForReuse` が親リストのロックの中で今の状態を見て決める。隠した項目で再表示を頼まれたものは `is_hidden` を false にし、チェック済みならチェックも外す（未チェックなら再表示だけ。新しい項目・チェックの履歴は作らない）。隠した項目なのに再表示を頼まれていないものは何も変えない（旧画面・ほかのメンバーが隠した後の古い画面から、再表示もチェック外しもしない）。再表示を頼まれたがすでに見えている項目は、チェック済みならチェックだけ外す。すでに今日のリストにある（見えていて未チェック）項目は変えない。隠したグループの中の項目は、項目そのものを隠していなくても隠した項目として扱う（D-293、下）。戻さなかった隠した項目は `hidden_item_ids` で返す（グループごとだと、項目の `is_hidden` では分からないため）。変えた項目は `unchecked_at` を空・`edited_by` を戻した人にし、再表示した項目のグループは空のときのチェックを外す（D-106）。応答の `reused_items`（`id`・`was_checked`・`was_hidden`）は、この通信で実際に変えた項目と変える前の状態だけ（D-280 で戻さなかった・すでにリストにあった項目は入れない）。画面の「元に戻す」は、画面が見ていた状態ではなくこの状態へ戻す。API-11 の `undo_reuse` は `is_checked` か `is_hidden` のどちらかと一緒に送り、true のときは送った値がどれも true（チェックを付ける・隠した状態へ戻す）のときだけ。`canUndoReuse` は、今の項目が見えていること（戻した後に隠されていない）も確かめ、取り消せないときは `is_checked`・`is_hidden` のどちらも変えずに今の項目を200で返す。再表示だけの取り消し（`is_hidden: true` だけ）は、チェックしたことがない項目でもよい。隠した項目にも `purchase_interval_days` は今までどおり返す（計算は変えない）。
- 隠したグループの中の項目の再利用（D-293）：`unhide_item_ids` に入った項目のグループが隠れていたら、`PackingListItemService::reopenGroups` が同じロック・トランザクションの中でグループを再表示し、選んでいない項目（一時削除の項目も）を個別に `is_hidden: true` にする。所属・順番・チェック・履歴・メモ・版・更新日時は変えない。グループがもう表示されていれば（ほかのメンバーが先に再表示した）、ほかの項目は変えない。再表示する前の状態は `reopened_groups`（`id`・`was_checked`〈空のグループのチェック、D-106〉・`item_ids`〈個別には隠していなかった項目〉）で返し、画面は取り消すとき（API-11 の `undo_reuse`）に、そのまま `reopened_group` へ1つ添える（`undo_reuse: true`・`is_hidden: true` と一緒のときだけ。V-09）。`hideReopenedGroup` は、項目がまだそのグループにあり、見えている項目が1つもなくなったときだけグループごと隠し、`item_ids` の個別の印を外す（ほかのメンバーが再表示した・足した項目が残っていれば隠さない）。`reopened_group` を送った API-11 だけ、応答に `is_group_hidden` を返す（グループごと隠すと項目の `is_hidden` は false に戻るため）。
- チェックの履歴（`packing_list_item_checks`、D-249）は、項目にチェックを付けたとき（API-11・37。すべての項目、D-264）に `CheckHistoryService::record()` で足し、項目ごとに新しい順に10件（`PackingListItemCheck::MAX_PER_ITEM`）まで残す。1つ前の記録（`previous_checked_at`）がなければ一緒に足し、作る前のチェックもたどれるようにする。API-37 は親リストをロックし、新しく付けた項目だけを記録する。1件ずつ1分以内に外したら、その記録も消す（D-122）。1分以内の付け直し（D-245）では足さない。API-91 は記録になくても `last_checked_at` を先頭に入れて返し、付けた人は API-07 と同じ条件・同じ形（`display_name` と `color`）で返す。移動では残し、複製・コピー・取り込みには写さない。項目の完全削除で消え、退会した人の `checked_by` は空にする。公開APIには出さない。
- チェックの履歴の削除（API-97、D-283）：`DELETE /api/items/{item}/check-history/{check}`。消す履歴は行の番号で決め（日時・順番では決めない）、ほかの項目の番号・先に消された番号は404。`PackingListItemService::deleteCheck` が親リストをロックし、消した後に `CheckHistoryService::syncItem` で項目の `last_checked_at`・`checked_by`・`previous_checked_at`・`previous_checked_by` を残った履歴の新しい2件に入れ直す（0件なら空）。1つ前も必ず入れ直す（消した履歴が、1分以内の戻し（D-122）で戻らないようにする）。どの履歴を消しても項目のチェックは変えない（D-288。履歴が0件になったチェック済みの項目は、`last_checked_at` が空のチェック済みになる）。本文は受け取らない（`NoBodyRequest`、V-47）。いちばん新しい履歴を消したら `unchecked_at` を空にし、直後のチェックを新しい購入として記録する（D-245 の付け直しにしない）。消せるのは、自分の履歴と、付けた人が今の所有者・メンバーにいない履歴（抜けた・外された・退会した人、記録なし）。今のメンバーのほかの人の履歴は、所有者でも422（`CheckHistoryService::canDelete`）。API-91 は行の番号 `id` と `can_delete` も返す（利用者のIDは返さない）。版（`grouping_revision`）・親の更新日時は変えず、応答は API-11 と同じ項目（`purchase_interval_days` も）。履歴の行がないチェック（D-264 より前のチェック）は migration で行として補ってあり、消す前にも `ensureRecorded` で補う。貼り付けでチェック済みで足す項目（API-74）も履歴に行を残す。項目にチェックの日時を入れる処理を足すときは、必ず履歴の行も足す（行がないと番号で消せない）。
- 普段の購入間隔（`purchase_interval_days`、D-278）は `PurchaseIntervalService` で読むたびに計算し、DB には保存しない。計算するのは「くり返し使うリスト」（`PackingList::isRecurring()`、D-286）だけで、カテゴリーでは分けない（買い物以外でも同じ計算。オフのリストは履歴を読まずに null を返す）。チェックの履歴（と `last_checked_at`）を日本時間の日付で1日1回にまとめ、直近6日分の間隔の中央値（0.5日刻み）を返す。購入日が3日に足りない・不規則（間隔が2つなら長いほうが短いほうの1.5倍を超える、3つ以上なら中央値の1.5分の1〜1.5倍に過半数が入らない）なら null。返すのは API-07 と、チェックで値が変わる API-11・37、履歴を消す API-97（D-283）だけ（`withPurchaseIntervals()`）。履歴は `forItems()` に項目をまとめて渡して1回で読み、項目ごとに問い合わせない。候補に出すか（80%〜2倍・同じ名前・並び・件数）は画面が決める。公開APIには出さない。
- 最後に追加した人・名前かメモを変えた人（`edited_by`、D-223）：項目を作るすべての処理（API-10・30・34・74・76・100、複製・コピー・取り込み・ほかのリストへ移す）で操作した本人を入れ、API-11 は名前かメモが変わったときだけ本人に替える（チェック・同じ値の送り直し・並べ替え・グループの移動では変えない）。元の項目の人は写さない。退会したら null。返し方は `checked_by` と同じ（`withMemberNames()`）。
- 上限値は Model の定数にまとめる（例：`PackingList::MAX_PER_USER`）。写真の読み取りの回数と月の額だけは、環境変数で変えられるよう `config/photo_reading.php` に置く（D-309）。
- キーワード検索では `%` と `_` をエスケープする。

## 写真の読み取り（F-53・D-305〜D-311）

- 読み取り1回を `ai_requests`（`AiRequest`）の1行に残し、その番号（id）を `reading_id` として使う。持つのは使った人・結果・回数・費用・登録したリストだけで、写真・AIへの指示の文・読み取った文字・AIの答えは、表・ログ・例外のどこにも入れない（D-310）。回数に数えるか（`is_counted`）と費用（`cost_yen`）は分けて持つ（D-309）。利用者・リストを消しても行は残す（SET NULL）。
- 使えるかは `PhotoReadingAccess::isAvailableTo()` で本人ごとに決め、API-04・07 の `can_use_ai` で返す（画面は true のときだけ入口を出す。上限に達していても true のまま）。使える人は、環境変数 `AI_ALLOWED_USER_IDS` に番号を書いた利用者だけで、空なら誰も使えない（開発環境でも同じ、D-309）。ほかの本人の応答（API-01・02・55）には入れない。読み取りの種類は環境変数 `AI_PHOTO_READER`（`config/photo_reading.php`）で、空なら使わない。`anthropic`（外部のAI）は、キーと、モデルの単価・為替がそろっているときだけ使える（費用を数えられないまま使わない。モデルを変えて単価を書かなければ、使えなくなる）。`fake`（決まった見本を返す仮の読み取り）は `APP_ENV` が local・testing のときだけ使え、本番では設定しても使えない（D-305）。仮の読み取りのときだけ、`can_use_ai` と一緒に `is_fake_ai: true` を返す（画面が「写真は外部へ送りません」と出す。外部のAIでは返さない）。テストは `phpunit.xml` で空にしてあるので、使うテストだけ `config()` で入れる。
- 読み取り（API-99、`POST /api/ai/list-photos`、V-50）が受け取るのは、写真（JPEG の data URL。中身2.5MB・長い辺2,000pxまで。確かめ方は、本人の写真（V-32）と `ReadsJpegDataUrl` で共有する）と、「くわしく読む」かどうか（`is_detailed`。省略はふだんの読み取り、D-311）だけ。`PhotoReadingService` が、使えるか → 1人1件ずつ → 上限（D-309）→ 読み取り → 結果（`status`）の順に進める。1人1件ずつと上限は、本人の行をロックした1つのトランザクションで確かめ、そのまま「読み取り中」の行を足す。読み取りは長くかかるので、このトランザクションの外で待つ（ほかの操作を止めないため）。途中で止まって「読み取り中」のまま残った行は、60秒（`AiRequest::PROCESSING_SECONDS`）を過ぎたら数えない。リストを変えないので `NotifyListChange` は付けない。
- 写真を渡すと候補が返る部品は `PhotoReader` 1つにし、外部のAIとのやりとりは、それを実装するクラスの中だけに書く（D-310）。ふだんの読み取りと「くわしく読む」は、`PhotoReadingMode` で渡し、使うモデルと見込みの額をこの部品が返し分ける（D-311）。あるのは、Claude で読み取る `AnthropicPhotoReader` と、写真を見ずに見本を返す `FakePhotoReader`。見本でどの結果を返すかは環境変数 `AI_FAKE_SCENE`（`FakePhotoScene`。空なら `ok`）で選ぶ。「くわしく読む」では、入れ替わったと分かるよう帽子が1件増え、`partial`・`unreadable` の場面でも読み取れる。自動テストから外部のAIを呼ばない（`TestCase` が外への送信を止めている。送る中身は `Http::fake()` で確かめる）。
- 外部のAI（D-310）：`laravel/ai` は、答えの形を決めて1回だけ聞く使い方（`PhotoReadingAgent`）でだけ使う。会話を残す機能は使わず、その表の migration は取り込まない。`app/Ai` は作らず `app/Services` に置く。設定は、送り先とキーを `config/ai.php`（laravel/ai の設定。Anthropic だけを書く）、種類・使える人・上限・モデル・単価を `config/photo_reading.php` に置く。AIの会社を変えるときは、先にプライバシーポリシー（SC-16）を直す（会社の名前を書くのはここだけで、「読み取る」の上の説明（SC-22-2）には書かない）。
- `AnthropicPhotoReader` が待つのは45秒まで。公開先の PHP は、待っている時間も含めて30秒で打ち切るので、送る前に60秒（`AiRequest::PROCESSING_SECONDS`）まで延ばす。もちこれからは送り直さない（混雑などの答えに10秒以内の `Retry-After` が付いたときだけ、laravel/ai が1回送り直す）。途中で切れた・断られた答えは、形が合っていても使わない。
- エラーの答えが届いた回は、費用を0円と記録する。つながらない・時間切れ・使用量が届かない回は分からないので、`cost_yen` を空のままにする（月の額では見込みの額で数える、D-309）。ログに残すのは、例外の名前・状態の番号・AIの会社のエラーの種類だけ（例外の文や元の例外には、送った中身が入ることがある）。
- 回数と費用の上限（D-309）は `PhotoReadingAccess::ensureWithinLimits` で確かめる。1人1日20回（`AI_DAILY_LIMIT_PER_USER`）、全員で月100円（`AI_MONTHLY_LIMIT_YEN`）まで。空なら既定値、0なら止める。日と月は日本時間で、読み取りを始めた日時（`created_at`）で区切る。「くわしく読む」も同じ1回と数え、月の残りがその見込みの額に足りなければ、「くわしく読む」だけを断る（D-311）。月の額は全員の合計なので、本人の行のほかに今月の行もロックする（月の初めての読み取りが重なると、DBが片方を止めることがあるので、トランザクションをやり直す）。
- 数え方：送る前に、回数に数える印（`is_counted`）と見込みの額（`estimated_cost_yen`）を入れる（途中で止まった分を数え漏らさないため）。答えを渡せなかった回（AI側の失敗・想定外の不具合）は `is_counted` を false に戻す。費用は回数と別で、数えない回でもかかった額（`cost_yen`）を残す。月の額では、`cost_yen` が空の回だけ見込みの額で数える。
- 回数と費用に数えるかは、読み取る部品の `isCounted()` で決める。仮の読み取りだけが false で、回数・費用に数えず、上限でも止めない（断ったときの画面は、場面の `daily_limit`・`monthly_limit` で確かめる）。本物のAIの部品は、使用量が分かったら、答えの中身を確かめる前に `$recordUsage` を呼ぶ（その後で失敗しても費用を残すため）。数え方のテストは、数える部品に差し替えて確かめる（`PhotoReadingLimitTest`）。
- 利用の記録は13か月（`AiRequest::RETENTION_MONTHS`）で、毎日の整理が消す。
- 部品の答えは信じず、`PhotoReadingNormalizer` が形・文字数・件数（20グループ・200件）・カテゴリーを条件に合わせてから返す（D-310）。同じ名前のグループは1つにまとめ、「未分類」という名前のグループの項目は、グループに入れない項目にする。同じ項目はまとめない（使うかは本人が選ぶ、D-307）。
- 読み取る側の失敗（つながらない・時間切れ・答えの形が違う）は `PhotoReadingFailedException` だけを部品の外へ出し（理由も元の例外も持たせない）、422 `ai_read_failed` で返す。502〜504 で返すと、画面が「通信できない」とみなす（D-302）。写真・答えを受け取る引数には `#[SensitiveParameter]` を付け、例外の記録にも出さない（D-310）。
- 1回の読み取りで登録できるのは1回だけ（D-308）。`PhotoReadingRegistrationService` が読み取りの行をロックし（新しく作る API-100 は退会と同じく本人→読み取り、今あるリストへ足す API-101 はほかの項目の操作と同じく親リスト→読み取りの順。API-101 で本人を先にロックすると、本人がほかの端末で同時に付けたチェックと待ち合う）、登録したら `packing_list_id` と `registered_at` を入れる。登録済みかは `registered_at` で見る（リストが完全に消えると `packing_list_id` は空になる）。同じ番号の送り直しは、何も作らずに200で最初のリストを返し（API-101 は、足した項目もグループも空の結果）、そのリストを削除していたら404。ほかの人の番号も404（D-43）。
- 送り直しかどうかは、追加の回数（D-97）を数える前にも確かめ、リスト100件・1時間1,000件に達していても最初のリストを返す。同時に届いて数えた後に分かったら、数えた分を戻す（`ItemAdditionLimiter::refund`）。読み取りの回数・費用の上限は、登録では見ない（D-309）。
- 写真から作成（API-100、`POST /api/lists/with-items`、V-51）は、リスト・グループ・項目・メモを1トランザクションで作る。リスト本体の条件は `StorePackingListRequest`（API-06）を継ぎ、リストは `PackingListService::create`、項目は API-34・74 と同じ `PackingListItemService::insertWithGroups` で作る。メモを渡すのは API-100・101 だけ（API-74 はメモを受け取らない、V-34）。チェックは受け取らず、いつもチェックなしで作る。
- 写真から今あるリストへ追加（API-101、`POST /api/lists/{list}/items/from-photo`、V-52、D-307）は、所有者と共同編集のメンバーが使える（`NotifyListChange` を付ける）。新しく足す分（`items`・`groups`）と今ある項目を使う分（`item_ids` など）を分けて受け取り、1トランザクションで行う（`PackingListItemService::addFromPhoto`）。どちらにするかは画面が決めて送る（`reviewMarks.ts`）。使えなかった項目（見た後に買われた・隠された）の代わりに、新しい項目を足さない。受け取る条件は、API-100 と `ValidatesPhotoItems` を、API-34 と `ValidatesReusedItems` を共有し、応答の形も API-34 と同じ（`BulkAddResultResource`）。片方だけ変えない。
- API-101 が API-34 と違うのは2つ。(1) くり返し使うリスト（D-286）がオフなら、見えている項目はチェック済みのまま変えない（`uncheckForReuse` の `$usesShownItems`。開いている間に設定が変わったときのため。隠した項目は、どちらでも再表示して使う）。(2) 新しい項目を足す同じ名前のグループが隠れていたら、再表示してから足す。前からある項目は個別に隠し、`reopened_groups` で返す（戻した項目がなくても入る）。追加の回数（D-97）に数えるのは新しい項目だけ。

## 認証トークン（Sanctum）

- 初期版ではトークンを更新しない（D-74）。
- トークンの発行は1か所にまとめ、`first_login_at` と `last_activity_at` を同時に設定する。会員登録（API-01）とログイン（API-02）の両方で使う（D-78）。
- 期限は `last_activity_at`（180日）と `first_login_at`（1年＝365日）で判定する。`last_used_at` は判定に使わない（D-36）。
- 判定は `AppServiceProvider` の `Sanctum::authenticateAccessTokensUsing`（`App\Services\TokenLifetime`）で行う。`expires_at`・`sanctum.expiration` を使うと二重の判定になるので設定しない。
- `last_activity_at` は `X-User-Activity` があるときだけ更新する。
- 失効させるトークン：ログアウトは現在の分、パスワード再設定・退会・未認証アカウントの削除は本人のすべて、メール変更の確定は現在以外のすべて。期限切れは1日1回の定期処理で削除する。
- 転送ヘッダーのIPをそのまま信用しない。転送元（TrustProxies）は信頼せず、Next.jsが合言葉（`NEXTJS_PROXY_KEY`）付きで渡した利用者のIPだけを `UseClientIpFromNextJs` で使う（D-41）。
- 公開先の Web サーバー（FrankenPHP の Caddy）の設定は `Caddyfile`。Railpack の標準はログが DEBUG で、通信のたびに合言葉・利用者のIP・リンクの署名が残るので、`level INFO` と、ヘッダー・URLの長い文字を除く設定を外さない（`CaddyfileLogTest` で確かめる）。ログのほかは標準に合わせる（D-41）。
- DBのエラーはログに残すが、文の中のSQLに値（リンクの文字・メールアドレス・項目名など）を入れない（`config/database.php` の `mask_bindings_in_exception_messages`、`DatabaseErrorLogTest`）。

## 管理コマンド

- `users:revoke-tokens 利用者ID` は、指定した本人の全トークンを無効にする（D-78）。`lists:moderate リストID` は、元のリストに運営による非公開を設定・解除する（D-48）。`public-lists:moderate 公開ID` は、通報メールの番号（公開ID）で公開を取り下げ、元のリストが残っていれば運営による非公開にする（D-197）。`tags:delete タグ名` は、不適切なタグを消して付いていた公開リストから外す（初期タグは消さず TagSeeder から外す、D-82）。対象IDと用途を混同せず、通報から自動実行しない。
- ログイン情報の無効化は、トークン発行と同じ本人のロックとトランザクションで行う。先に発行が始まった情報も含めて削除し、対象以外の利用者には影響させない。
- D-78の操作後は次の通信で401になり、正しい認証情報で再ログインできる。本人情報・リスト・公開状態・保存候補・再設定情報は変更しない。
- 正常終了時は対象IDと削除件数だけを表示し、0件でも成功とする。ID不正・対象不在・処理失敗は失敗終了とし、トークン・パスワード・例外のSQLを出力しない。
- 動作確認はテストDBと専用の確認用データで行う。本番での実行はルートの確認ルールに従う。

## 定期処理

- 日次処理は `routes/console.php` に登録し、`withoutOverlapping()` で同じ処理の重複起動を防ぐ。Command は Service を呼び、業務処理は Service に置く。
- 未認証アカウント・削除したリストと抜けたメンバー（10分以上たったもの、D-260）・削除済みの持ち物・期限切れログイン情報・使われなくなった利用者のタグ（D-82）・13か月たった写真の読み取りの記録（D-309）は `maintenance:cleanup`、未確認通報の通知は `reports:notify` を使う（D-35・44・47・78）。
- 未認証アカウントの削除は、メール認証・トークン発行・再設定情報の作成と同じ本人のロックで直列にする。ロック後に削除条件を確かめ直し、外部キーのない認証情報も同じトランザクションで消す（D-44・52）。
- 削除済み持ち物の完全削除は、復元と同じ親リストのロックを取って削除条件を確かめ直す。保管データの整理では親の `updated_at`・`grouping_revision` を変えない（D-35・59）。
- 期限の境界や競合は `mochikore_test` で確認する。通常の開発データに日次削除を直接実行してテストしない。
- `schedule:list` は登録の確認だけ。開発用の `schedule:work` と、本番の定期起動・実メール配信の確認は手順書第16・17章に従い、実施状況を分けて報告する。

## Migration

- `users` に `name` はない（D-32）。登録・Factory・Seeder・Resource で名前を扱わない。共同編集の表示名は `display_name`（D-119）で、会員登録（API-01）で必ず受け取る（NOT NULL、D-127）。招待・参加（API-56・62）では受け取らない。
- 写真（D-128）は `user_avatars`（`user_id` が主キー、`image` は BLOB）に持ち、`users` に入れない（ログインのたびに読むため）。画像は作り直さず、中身が256px四方のJPEG・60KBまでかだけを確かめる（V-32）。PHP の GD などの画像の拡張は入れていない。
- アプリの時刻は `Asia/Tokyo`。MySQL は UTC のままなので、日時は Laravel の `now()` で入れる。`useCurrent()`・`CURRENT_TIMESTAMP`・SQL の `NOW()` を使わない（時刻が9時間ずれる）。
- API の日時は UTC（末尾 `Z`）で返す（D-55）。Laravel の標準の JSON 変換に任せ、日本時間の文字列に直さない。
- 適用済みのファイルを書き換えず、新しいファイルを足す。
- ファイルは `php artisan make:migration` で作る。
- 削除時の動き（CASCADE・SET NULL・RESTRICT）は `04_テーブル定義` のとおりにする。
- `env()` は `config/` の中だけで使う。
- CategorySeeder は繰り返しても重複しない形にする。
- 「自分だけ」のグループ（D-236）はやめた（D-282）。使っていた列 `packing_list_groups.private_user_id` と表 `packing_list_private_revisions` は `drop_private_columns_from_packing_list_groups` の migration で消す。「自分だけ」のグループが残っていたら、`ensure_no_private_groups_remain` とこの migration が何も変えずに失敗し、版の切り替えを止める（残したまま進めると、中身がほかのメンバーに見え、誰のものだったかも分からなくなるため）。API-30・44 の `is_private` は、開いたままの旧画面のために false だけを受け取って使わず、true は 422 にする（非公開のつもりの内容をみんなに見せない）。

## テスト

- テストは `mochikore_test` で動かす。`phpunit.xml` の `DB_CONNECTION` は `mysql`、`DB_DATABASE` は `mochikore_test`。SQLite だけで確認済みにしない。
- 権限・上限・競合・トランザクションを必ず確認する。まず各APIの「成功1件と主な失敗」を書く。
- Pint は設定ファイルを作らず、標準の `laravel` プリセットを使う。

```bash
./vendor/bin/pint --test
php artisan test
```
