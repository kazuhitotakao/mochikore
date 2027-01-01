// 06_API詳細の項目名のまま（snake_case）で扱う（D-55）

export type User = {
  id: number;
  email: string;
  email_verified_at: string | null;
  // D-119：共同編集のメンバーに見せる表示名。会員登録で必ず入れる（D-127）
  display_name: string;
  pending_email: string | null;
  has_public_lists?: boolean;
  // D-309：写真の読み取りを使えるか（API-04 だけが返す）。true のときだけ「写真から作成」（SC-06-11）を出す。
  // 画面が先に新しくなり、API がまだ返していない間はない（undefined）
  can_use_ai?: boolean;
  // 開発用の仮の読み取り（D-305）のときだけ、true で返る。本物のAIでは返らない
  is_fake_ai?: boolean;
};

// API-01・02 の Laravel の応答。token は Next.js のサーバーだけが受け取る（D-72）
export type AuthTokenResponse = {
  data: {
    token: string;
    user: User;
  };
};

// API-23 メール認証の結果。共同編集の招待リンクから登録した人にだけ、その招待リンクの文字を返す（D-121）
export type EmailVerificationResult = {
  invite_token: string | null;
};

// API-18。表示順（その他が最後）で返る
export type Category = {
  id: number;
  name: string;
  example: string;
  // D-286：このカテゴリーのリストは、選ばなくても「くり返し使うリスト」にするか（買い物だけ true）。
  // 画面が先に新しくなり、API がまだ返していない間はない（undefined）
  is_recurring_default?: boolean;
};

// リストの中に入れて返すカテゴリー
export type CategorySummary = {
  id: number;
  name: string;
};

// API-05 自分のリスト一覧の1行（D-63）
export type PackingListSummary = {
  id: number;
  title: string;
  description: string | null;
  category: CategorySummary;
  items_count: number;
  // D-187：カードの右に出す未チェックの数（削除済みは数えない）
  unchecked_items_count: number;
  is_public: boolean;
  public_list_id: number | null;
  has_share_link: boolean;
  // D-119：共同編集で参加しているリストも並ぶ。is_owner は自分が所有者か、member_count は所有者を除くメンバーの数
  is_owner: boolean;
  member_count: number;
  // D-138：所有者のリストに有効な招待リンクがあるか（「招待中」の印）。メンバーには false
  is_inviting: boolean;
  updated_at: string;
  // D-170：作成日の並び順とカードの作成日に使う
  created_at: string;
  // D-170：「手動で並べ替え」での本人の位置（上から0〜）。まだ並べていなければ null（一覧の一番上に出す）
  sort_order: number | null;
  // D-218：本人がピン留めしているか（人ごと）。ピン留めしたリストは、並び順にかかわらず一覧の先頭にまとめる
  is_pinned: boolean;
  // D-238：本人が自分の一覧から非表示にしているか（人ごと）。非表示のリストも並び順のまま返し、画面が一覧の下に分けて出す
  is_hidden: boolean;
};

// D-170：自分のリスト一覧の並び順（users.list_sort）。初めは更新が新しい順（D-24）
export type ListSort =
  | "updated_newest"
  | "updated_oldest"
  | "created_newest"
  | "created_oldest"
  | "custom";

// API-05。並び順を meta で一緒に返す（D-170）。
// D-204：一覧の下の「自分の公開リスト」のカードに、公開リストの件数と、いいね・コピーした人の合計を出す
export type PackingListIndex = {
  data: PackingListSummary[];
  meta: {
    list_sort: ListSort;
    public_lists_summary: PublicListsSummary;
  };
};

export type PublicListsSummary = {
  lists_count: number;
  likes_count: number;
  copies_count: number;
};

// API-15・16：表示名の公開を選んだ一般公開のリストだけ、表示名が入る（D-32）。
// 日時（公開リストは最初に公開した日時 published_at、限定公開のリンクは作成日時 created_at、D-136）は画面で使わない
export type PublicPackingListSummary = {
  id: number;
  title: string;
  description: string | null;
  category: CategorySummary;
  author_display_name?: string | null;
};

// D-203：いいねと、一度でもコピーした人の数（API-15・16・81。限定公開のリンクにはない）
export type PublicReactionCounts = {
  likes_count: number;
  copies_count: number;
};

// D-82：公開リストに付けたタグの名前（選んだ順）。API-14〜16・73・81・83・96 で返す。限定公開のリンクにはない
export type PublicListTags = {
  tags: string[];
};

// API-15 の1件（公開リスト一覧 SC-10 のカード）
export type PublicListCard = PublicPackingListSummary &
  PublicReactionCounts &
  PublicListTags;

// API-81・83 の1件（自分の公開リスト SC-21）
export type PublishedListSummary = PublicListCard & {
  published_at: string;
};

// API-84・85：いいねした・取り消した後の状態と数（D-203）
export type PublicLikeState = {
  is_liked: boolean;
  likes_count: number;
};

export type PaginatedResponse<T> = {
  data: T[];
  links: {
    first: string;
    last: string;
    prev: string | null;
    next: string | null;
  };
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

// API-15：公開リスト一覧。sort は使った並び順（選んでいなければ Laravel が決める、D-208）。
// category_counts はカテゴリーごとの公開リストの件数で、全体が少ないうちは null（D-207）
export type PublicListIndex = PaginatedResponse<PublicListCard> & {
  meta: {
    sort: "newest" | "most_copied";
    category_counts: { category_id: number; lists_count: number }[] | null;
    // D-82：「タグで探す」に出すおすすめのタグ（使われているタグだけ、8件まで）。カテゴリーを選んでいればその中で数える
    suggested_tags: string[];
  };
};

// API-94：「タグを選択」の画面のおすすめ。カテゴリー関連は20件まで、共通タグは件数で切らない（D-82。利用者の指示で8件の上限をやめた）
export type TagSuggestions = {
  category: string[];
  common: string[];
};

// API-95：入力したときの候補（10件まで）と、同じタグが候補にあるか（ないときだけ「＋ 追加」を出す、D-82）
export type TagSearchResult = {
  tags: string[];
  exact_match: boolean;
};

// リスト本体。API-06・08 の応答（D-67）
export type PackingList = {
  id: number;
  title: string;
  description: string | null;
  category: CategorySummary;
  // D-286：くり返し使うリストか（選んでいなければ、カテゴリーの初期設定）。オンのリストだけ「いつもの」・候補・普段の間隔を出す。
  // 画面が先に新しくなり、API がまだ返していない間はない（undefined。isRecurringList で読む）
  is_recurring?: boolean;
  // D-286：利用者が自分で選んだ設定か。false ならカテゴリーの初期設定に従っていて、カテゴリーを変えると一緒に変わる
  is_recurring_chosen?: boolean;
  is_public: boolean;
  moderated_at: string | null;
  updated_at: string;
};

// D-122・D-248：グループごとのチェックの動き。旧画面との互換用で、Laravel はいつも normal を返す
export type GroupCheckMode = "normal" | "repeat";

export type PackingListGroup = {
  id: number;
  name: string;
  sort_order: number;
  check_mode: GroupCheckMode;
  // D-250：隠したグループ。中の項目もまとめて隠れる。共同編集のメンバーにも同じに隠れ、
  // 公開・限定公開の内容には入れないので、公開の画面の型にはない
  is_hidden: boolean;
};

export type PackingListItem = {
  id: number;
  name: string;
  // D-141：補足のメモ（200文字まで・途中の改行あり）。なければ null
  memo: string | null;
  // null は未分類（D-56）
  group_id: number | null;
  // D-295：未分類の項目の置き場所。どのグループのすぐ上か（null は全部のグループの下・グループの中の項目）
  above_group_id: number | null;
  sort_order: number;
  is_checked: boolean;
  // D-250：隠した項目。共同編集のメンバーにも同じに隠れる。公開・限定公開の内容には入れない
  is_hidden: boolean;
  // D-122：最後にチェックを付けた日時（UTC）。チェックしたことがなければ null。
  // D-264：行に「前回」として出す（すべての項目）
  last_checked_at: string | null;
  // D-270：その1つ前にチェックを付けた日時（UTC）。2回目のチェックから入る（なければ null）。あれば「いつもの」（SC-08）に出す
  previous_checked_at: string | null;
  // D-278：普段の購入間隔（何日ごとか。0.5日刻み）。くり返し使うリスト（D-286）で、チェックした日が3日以上あり規則的な項目だけ。それ以外は null。
  // API-07 とチェックを変える API-11・37 だけが返し、ほかの応答にはない（undefined）
  purchase_interval_days?: number | null;
  // D-130：最後にチェックを付けた人（last_checked_at と組。外しても残る）。チェック済みの行に出す（D-266）。API-07 とチェックを変える API-11・37 だけが返し、
  // ほかの応答にはない（undefined）。メンバーがいる共同編集のリストで、今の所有者・メンバーが付けた持ち物だけ。それ以外は null
  checked_by?: MemberName | null;
  // D-223：最後に追加した人・名前かメモを変えた人。チェックしていない持ち物の行に出す。API-07 と、項目を足す・名前やメモを変える
  // API-10・11・34・74・76（とチェックを変える API-37）だけが返し、ほかの応答にはない（undefined）。
  // メンバーがいる共同編集のリストで、今の所有者・メンバーが足した・変えた持ち物だけ。それ以外は null
  edited_by?: MemberName | null;
};

// API-91・D-249・D-264：項目のチェックの履歴の1件（新しい順に10件まで）。checked_at は UTC。
// checked_by はメンバーがいる共同編集のリストで、今の所有者・メンバーが付けたときだけ（D-130 と同じ）。それ以外は null
export type ItemCheck = {
  // D-283：1件ずつ消すための番号。最後のチェックから補った行のない履歴は null（消せない）
  id: number | null;
  checked_at: string;
  checked_by: MemberName | null;
  // D-283：見ている人が消せるか。共同編集のリストで、今のメンバーのほかの人が付けた履歴は false
  can_delete: boolean;
};

// D-130・D-223：チェックした人・追加・変えた人の表示名。自分の分も返す。利用者のIDは返さない（D-119）
export type MemberName = {
  display_name: string;
  // D-266：表示名に添える丸の色の番号（0〜5）。人ごとに決まり、同じリストの中では重ならない（7人目からは重なる）。
  // 同じ顔ぶれなら、所有者が誰でも・どのリストでも同じ番号になる
  color: number;
};

// API-16：チェック状態と前回チェックした日を型にも含めず、公開画面から編集操作へ渡さない。
// いいね・コピーした人の数と、見ている人がいいねしているか・公開した本人かは API-16 だけが返す（API-48 にはない、D-203）。
// タグも API-16 だけ（D-82）
export type PublicPackingListDetail = PublicPackingListSummary &
  Partial<
    PublicReactionCounts &
      PublicListTags & { is_liked: boolean; is_owner: boolean }
  > & {
    groups: Omit<PackingListGroup, "is_hidden">[];
    items: Omit<
      PackingListItem,
      | "is_checked"
      | "is_hidden"
      | "last_checked_at"
      | "purchase_interval_days"
      | "checked_by"
      | "edited_by"
    >[];
  };

// よく使う項目1件。API-31・32 で同じ形（D-66・D-72）
export type SavedItem = {
  id: number;
  name: string;
  category: CategorySummary;
};

// よく使うグループ1件。API-39・40 で同じ形（D-102）
export type SavedGroup = {
  id: number;
  name: string;
  check_mode: GroupCheckMode;
  // D-172：中の項目の名前（保存した順）。グループ整理（SC-09）で保存したもの・今までに保存したものは空
  items: string[];
  category: CategorySummary;
};

// API-29 グループ整理用の最新状態。よく使う項目の選択（SC-08）では grouping_revision を使う。
// category は、グループ整理（SC-09）がこのリストのカテゴリーのよく使うグループを読むときに使う（D-102）
export type GroupingState = {
  grouping_revision: number;
  // F-35・D-119：共同編集のリストか（所有者でない・メンバーがいる）を見分ける。API-05・07 と同じ項目
  is_owner: boolean;
  member_count: number;
  category: CategorySummary;
  groups: PackingListGroup[];
  items: PackingListItem[];
};

// API-30 グループ整理の保存結果。group_key_map は下書きの key → 保存後のグループID
export type GroupingSaveResult = GroupingState & {
  group_key_map: Record<string, number>;
};

// API-34 一括追加と、API-101 写真から読み取った項目の追加の結果。追加した持ち物は選んだ順（API-101 は確認画面の並びの順）
export type BulkAddResult = {
  grouping_revision: number;
  // D-172：この通信で新しく作ったグループだけ。同じ名前の今あるグループに足したときは入らない
  groups: PackingListGroup[];
  items: PackingListItem[];
  // D-270・D-307：「いつもの」・写真の確認画面で戻す持ち物として送った item_ids のすべて（表示順）。送らなければ []。
  // チェックを外して戻した持ち物は is_checked が false。D-280：見た後に買われていて戻さなかった持ち物は true のまま
  unchecked_items: PackingListItem[];
  // D-285：この通信で実際に戻した持ち物と、戻す前の状態。「元に戻す」は、この状態へ戻す。
  // 画面より先に Laravel が新しくなるとは限らないので、届かないときも落とさない（戻した項目なしとして扱う）
  reused_items?: ReusedItem[];
  // D-293：この通信で再表示したグループと、再表示する前の状態。中の、選んでいない項目は個別に隠れている。
  // D-307：API-101 では、新しい項目を足す先のグループが隠れていたときも入る（戻した項目がなくても入る）
  reopened_groups?: ReopenedGroup[];
  // D-285・D-293：項目かグループが隠れていて、戻さなかった項目（ほかのメンバーが隠した直後など）
  hidden_item_ids?: number[];
};

// API-34・101 で戻した持ち物の、戻す前の状態（D-285）
export type ReusedItem = {
  id: number;
  was_checked: boolean;
  was_hidden: boolean;
};

// API-34・101 で再表示したグループの、再表示する前の状態（D-293）。was_checked は空のグループに付けたチェック（D-106）、
// item_ids は個別には隠していなかった項目。取り消すとき（API-11 の reopened_group）に、このまま送る
export type ReopenedGroup = {
  id: number;
  was_checked: boolean;
  item_ids: number[];
};

// API-11 で追加を取り消した結果。reopened_group を送ったときだけ、グループごと隠れたかも届く（D-293）
export type UndoReuseResult = PackingListItem & { is_group_hidden?: boolean };

// API-98 グループの中の隠した項目をまとめて再表示した結果（D-294）。送った項目のうち、今そのグループに見えている項目。
// ほかのメンバーが先に消した・移した・グループごと隠した項目は入らない
export type UnhideItemsResult = { item_ids: number[] };

// API-74 貼り付けた文からまとめて追加した結果（D-161）。groups は新しく作ったグループだけ、items は足した順
export type PasteItemsResult = {
  grouping_revision: number;
  groups: PackingListGroup[];
  items: PackingListItem[];
};

// API-99 写真に書いてある項目1件。メモは数量・注意書きなど（D-305）
export type PhotoReadingItem = { name: string; memo: string | null };

// API-99 写真の読み取りの結果（F-53、D-305）。reading_id は登録（API-100・101）で1回だけ使える番号（D-308）
export type PhotoReading = {
  reading_id: number;
  // no_items は文字は読めたが項目がない、unreadable は文字を読めない（SC-22-4 で分けて出す）
  result: "ok" | "no_items" | "unreadable";
  // 読めない所があった
  has_unread: boolean;
  // 200件・20グループを超えた分を除いた
  truncated: boolean;
  // リスト名とカテゴリーの案。決められなければ null で、本人が入れる
  title: string | null;
  category_id: number | null;
  // グループに入れない項目
  items: PhotoReadingItem[];
  groups: { name: string; items: PhotoReadingItem[] }[];
};

// API-75 項目をグループにした結果（D-166）。項目は見出しに変わり、group は中が空
export type ItemToGroupResult = {
  group: PackingListGroup;
};

// API-76 グループを項目にした結果（D-166）。item は見出しから作った項目（グループに入っていない項目の最後）、
// items は中にあった項目（グループの外へ出て、item の後ろに元の順で並ぶ）
export type GroupToItemResult = {
  item: PackingListItem;
  items: PackingListItem[];
};

// API-12 持ち物の削除。is_public は親リストの公開状態（D-136で、削除しても変わらない）
export type ItemDeleteResult = {
  is_public: boolean;
};

// API-53・54 公開リスト・限定公開のリストから取り込んだ結果（D-118）。元のリストの情報は返らない（D-32）
export type ItemImportResult = {
  list: { id: number; title: string };
  count: number;
};

// API-51・52 選んだ持ち物を別のリストへコピー・移動した結果（D-118）。is_public は元のリストの公開状態（D-136で、移しても変わらない）
export type ItemTransferResult = ItemImportResult & {
  is_public: boolean;
};

// API-14・73 公開・非公開の切り替えと公開内容の更新の結果（D-136）
// API-07 自分のリストの内容。削除済みの持ち物は含まない
export type PackingListDetail = PackingList & {
  // D-198：自分のリスト一覧へ戻ったときに、読み直しを待たずに作成日の並びにも置くため
  created_at: string;
  grouping_revision: number;
  // D-114：限定公開のリンク（32文字の英数字）。本人用の取得にだけ含め、なければ null
  share_token: string | null;
  // D-136：公開内容を保存した日時（「11/29の内容」）。公開していなければ null
  public_updated_at: string | null;
  public_list_id: number | null;
  // D-119：is_owner は自分が所有者か、member_count は所有者を除く共同編集のメンバーの数。
  // 招待リンク（32文字の英数字）と期限は所有者にだけ、期限内のものを返す
  is_owner: boolean;
  member_count: number;
  // D-279：見ている本人の利用者ID。リストの上の買い足し候補の行（SC-07-30）の見送りと表示の設定を、端末に利用者ごとに
  // 覚える鍵にする。画面が先に新しくなり、API がまだ返していない間はない（undefined。その間は行も設定も出さない）
  viewer_id?: number;
  // D-309：見ている本人が写真の読み取りを使えるか。true のときだけ「写真から」（SC-08-9）を出す。
  // 画面が先に新しくなり、API がまだ返していない間はない（undefined）。端末に覚える内容（D-304）にも入れない
  can_use_ai?: boolean;
  // 開発用の仮の読み取り（D-305）のときだけ、true で返る（User と同じ）
  is_fake_ai?: boolean;
  // D-268：リスト名の下に出す、所有者とメンバー全員（所有者が先、あとは参加した順。自分も入る）。個人用のリストでは空。
  // 画面が先に新しくなり、API がまだ返していない間はない（undefined）
  members?: MemberName[];
  invite_token: string | null;
  invite_expires_at: string | null;
  // D-106：空グループのチェックは本人用の取得にだけ含める。
  groups: (PackingListGroup & { is_checked: boolean })[];
  items: PackingListItem[];
};

// API-63 チャンネルの認可（D-119・F-35）。pusher-js へそのまま渡す署名
export type RealtimeAuth = {
  auth: string;
};

// API-56 共同編集の招待リンク（D-119）
export type InviteLink = {
  invite_token: string;
  invite_expires_at: string;
};

// API-70・71 本人の写真（D-128）。256px四方の JPEG の data URL。載せていなければ null
export type MyAvatar = { avatar: string | null };

// API-58 共同編集の所有者とメンバー（D-119）。見せるのは表示名と写真（D-128）だけで、メールアドレスは返らない
export type ListMembers = {
  owner: { display_name: string; avatar: string | null; is_me: boolean };
  members: {
    // メンバーを外すとき（API-59）に使う番号
    id: number;
    display_name: string;
    avatar: string | null;
    joined_at: string;
    is_me: boolean;
  }[];
};

// API-61 招待リンクを開いた人に見せる内容（D-119）。member_count は所有者を除くメンバーの数
export type Invitation = {
  list: { id: number; title: string };
  owner_display_name: string;
  member_count: number;
  status: "joinable" | "member" | "owner" | "full";
};

// API-62 参加した結果（D-119）
export type InvitationJoinResult = {
  list: { id: number; title: string };
};

// API-65〜68 まとめ表示（D-124）。本人だけのもの。lists は今見られるリストだけが選んだ順で届く。
// リストの中身は API-07 でリストごとに読む
export type CombinedView = {
  id: number;
  name: string;
  lists: { id: number; title: string }[];
  updated_at: string;
  // D-171：作成日の並び順に使う
  created_at: string;
  // D-171：「手動で並べ替え」での位置（上から0〜）。まだ並べていなければ null
  sort_order: number | null;
};

// API-65（D-171）。まとめ表示は本人が選んだ並び順で届き、その並び順も meta で届く
export type CombinedViewIndex = {
  data: CombinedView[];
  meta: { combined_view_sort: ListSort };
};

// 06_API一覧「エラーコード一覧」のうち Laravel が返す25種類と、Next.js の窓口だけが返す origin_not_allowed
export type ApiErrorCode =
  | "validation_error"
  | "email_already_registered"
  | "invalid_credentials"
  | "invalid_password"
  | "list_limit_reached"
  | "saved_item_limit_reached"
  | "saved_group_limit_reached"
  | "item_limit_reached"
  | "list_has_no_items"
  | "list_collaborative"
  | "list_not_private"
  | "member_limit_reached"
  | "joined_list_limit_reached"
  | "combined_view_limit_reached"
  | "public_list_limit_reached"
  | "link_invalid"
  | "unauthenticated"
  | "email_not_verified"
  | "list_moderated"
  | "not_found"
  | "too_many_requests"
  | "server_error"
  | "grouping_conflict"
  | "ai_unavailable"
  | "ai_read_failed"
  | "origin_not_allowed";

export type ApiErrorBody = {
  message: string;
  code: ApiErrorCode;
  errors?: Record<string, string[]>;
  retry_after?: number;
};
