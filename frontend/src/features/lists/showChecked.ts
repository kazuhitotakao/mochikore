// D-94：自分のリストの内容（SC-07）でチェック済みを表示したまま、リスト編集（SC-06）・グループ整理（SC-09）へ
// 行って戻ったときだけ、表示を引き継ぐ（利用者の指示）。表示の切替は画面の中の状態なので、行き来のURLで渡す。
// SC-09 では、同じ印でチェック済みも分類の対象にする（D-95）。行き来のURLは features/combined-views/returnPath.ts の
// listPagePath で作る（開いた元のまとめ表示も一緒に渡す、D-124）
export const SHOW_CHECKED_PARAM = "show_checked";

export function isShowChecked(value: string | string[] | undefined): boolean {
  return value === "1";
}

// D-232（利用者が案から選んだ）：繰り返し利用のグループの見出しの「チェック済みを表示」で出しているグループ。
// リスト名の行の「チェック済みを表示」と同じく、SC-06・SC-09 へ行って戻ったときだけ引き継ぎ、開き直すと隠して始める。
// グループのIDを「-」でつなぐ（公開ページの戻り先の形 publicSearch.ts に合わせ、「,」「%」を使わない）
export const SHOWN_GROUPS_PARAM = "shown_groups";

export function shownGroupIdsFrom(
  value: string | string[] | undefined,
): number[] {
  if (typeof value !== "string" || !/^[1-9][0-9]*(-[1-9][0-9]*)*$/.test(value))
    return [];
  return value
    .split("-")
    .map(Number)
    .filter((id) => Number.isSafeInteger(id));
}
