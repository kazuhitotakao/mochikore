// D-280：画面だけで付けたチェックは、保存できるまで端末の時刻を前回のチェックとして持つ（ListDetail の checkedLocally）。
// 「戻す」（API-34 の item_ids）では、画面が見ていた日時と今の記録を Laravel が幅を持たせずに比べるので、
// 端末の時刻は送れない。保存できたときに、画面に出していた日時と Laravel が記録した日時の組を覚え、
// 保存の前に選んだ項目も、保存できた日時で比べられるようにする。
// 保存は画面を離れても続く（itemSaveQueue）ので、画面の部品ではなくここに持つ。項目ごとに最後の1組だけ。
// saved が null なら、そのチェックは保存できなかった（画面は付ける前に戻している）
const savedChecks = new Map<number, { shown: string; saved: string | null }>();

/** 自分のチェックが保存できた。shown は保存の間に画面へ出していた日時、saved は Laravel が返した日時 */
export function rememberSavedCheck(
  itemId: number,
  shown: string | null,
  saved: string | null,
): void {
  if (shown === null || saved === null || shown === saved) return;
  savedChecks.set(itemId, { shown, saved });
}

/** 画面だけで付けたチェックが保存できなかった。shown は保存の間に画面へ出していた端末の時刻 */
export function rememberFailedCheck(
  itemId: number,
  shown: string | null,
): void {
  if (shown !== null) savedChecks.set(itemId, { shown, saved: null });
}

/**
 * 画面が持っていた前回のチェック（at）が、保存できなかったチェックか。そのチェックは Laravel にないので、
 * 「戻す」では送らない（画面でも外れている）。保存を待ってから呼ぶ（waitForItemSaves）
 */
export function isFailedCheck(itemId: number, at: string | null): boolean {
  const check = savedChecks.get(itemId);
  return check !== undefined && check.shown === at && check.saved === null;
}

/**
 * 画面が持っていた前回のチェックの日時を、Laravel の記録と比べられる日時にする。
 * 自分のチェックの保存の前に出していた端末の時刻なら、保存できた日時。それ以外（API が返した日時）はそのまま。
 * 保存を待ってから呼ぶ（waitForItemSaves）
 */
export function savedCheckedAt(
  itemId: number,
  at: string | null,
): string | null {
  const check = savedChecks.get(itemId);
  return check?.shown === at && check.saved !== null ? check.saved : at;
}
