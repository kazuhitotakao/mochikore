import type { CategorySummary } from "@/types/api";

// D-286：「くり返し使うリスト」の初期設定がオンのカテゴリー。D-287：言葉を買い物用（「買い足し候補」など）にするカテゴリー。
// カテゴリーは11種類で固定（D-267）で、id は登録の順で決まり環境ごとに同じとは限らないので、名前で見分ける
export const SHOPPING_CATEGORY_NAME = "買い物";

/**
 * D-286（利用者の指示）：くり返し使うリストか。オンのリストだけ、チェックの履歴から「いつもの」（SC-08）・追加欄の候補・
 * 普段の間隔を出す。今の設定は Laravel が決めて返す（is_recurring。選んでいなければカテゴリーの初期設定）。
 * 画面が先に新しくなり、API がまだ返していない間（undefined）は、今までどおり買い物のリストだけオンにする
 */
export function isRecurringList(list: {
  is_recurring?: boolean;
  category: CategorySummary;
}): boolean {
  return list.is_recurring ?? list.category.name === SHOPPING_CATEGORY_NAME;
}

/**
 * D-286：リストの作成・編集（SC-06）で、そのカテゴリーを選んだときの初期設定。API-18 が返す。
 * API がまだ返していない間は、今までどおり買い物だけオン
 */
export function isRecurringByDefault(category: {
  name: string;
  is_recurring_default?: boolean;
}): boolean {
  return (
    category.is_recurring_default ?? category.name === SHOPPING_CATEGORY_NAME
  );
}

/**
 * SC-06-10：Laravel が「くり返し使うリスト」の設定を扱えるか（API-18 が初期設定を返すか）。
 * 画面が先に新しくなった間はスイッチを出さない（古い Laravel は、編集では送った設定を422で断り、新規では黙って捨てるため）
 */
export function supportsRecurringSetting(
  categories: { is_recurring_default?: boolean }[],
): boolean {
  return categories.some(
    (category) => category.is_recurring_default !== undefined,
  );
}

/**
 * SC-06-10：スイッチを押していない間の向き。前に選んだ設定があればそれを保ち、
 * なければ今選んでいるカテゴリーの初期設定に従う（カテゴリーを選ぶ前はオフ）
 */
export function recurringBase(
  list:
    | {
        is_recurring?: boolean;
        is_recurring_chosen?: boolean;
        category: CategorySummary;
      }
    | undefined,
  selected: { name: string; is_recurring_default?: boolean } | undefined,
): boolean {
  if (list?.is_recurring_chosen) return isRecurringList(list);
  return selected !== undefined && isRecurringByDefault(selected);
}

/**
 * SC-06-10：スイッチを押した後の「この画面で選んだ値」。押す前の向き（shown）を逆にし、
 * それが押していないときの向き（base）と同じなら null（選んでいない）に戻す。
 * null の間は is_recurring を送らないので、押して元へ戻しただけでは、選んでいないリストを選んだことにしない
 */
export function pressedRecurring(
  shown: boolean,
  base: boolean,
): boolean | null {
  const next = !shown;
  return next === base ? null : next;
}

// D-287：チェックの履歴から出す一覧・知らせの言葉。買い物のリストでは「買う」、ほかのリストでは「チェックする」と書く
export type ReuseWords = {
  // 「いつもの」のいちばん上の見出し（そろそろ必要な項目、D-278）
  restockHeading: string;
  // 「いつもの」の下の見出し（1回だけチェックした項目、D-273）
  recentHeading: string;
  // 見た後にチェックされていて、戻さなかった項目の知らせ（D-280）。「牛乳は購入済みです。」の「は」より後ろ
  done: string;
  // 選んだ項目がどれも戻せなかったときの知らせ
  allDone: string;
};

const SHOPPING_WORDS: ReuseWords = {
  restockHeading: "買い足し候補",
  recentHeading: "最近買ったもの",
  done: "購入済みです。",
  allDone: "選んだ商品はすべて購入済みです。",
};

const GENERAL_WORDS: ReuseWords = {
  restockHeading: "そろそろやること",
  recentHeading: "最近チェックしたもの",
  done: "チェック済みです。",
  allDone: "選んだ項目はすべてチェック済みです。",
};

/**
 * D-287（利用者の指示）：リストのカテゴリーに合う言葉。買い物以外のリストに「買う」「購入」「商品」と出さない。
 * 「いつもの」「約n日ごと」「n日前」「追加しました」「元に戻す」はどのカテゴリーでも同じなので、ここには入れない
 */
export function reuseWords(categoryName: string): ReuseWords {
  return categoryName === SHOPPING_CATEGORY_NAME
    ? SHOPPING_WORDS
    : GENERAL_WORDS;
}
