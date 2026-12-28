/**
 * D-259（利用者が案から選んだ）：グループを消すとき、送らない項目（見えていない、隠した項目、D-250）の数。
 * Laravel（API-38）は、グループに残った項目を未分類へ移して残す（D-250）。画面の反映（ListDetail の
 * handleBulkDeleted）と同じ決まりで数え、確認に残ることを添える
 */
export function unsentGroupItems(
  items: readonly { id: number; group_id: number | null }[],
  sentItemIds: readonly number[],
  groupIds: ReadonlySet<number>,
): number {
  const sent = new Set(sentItemIds);
  let kept = 0;
  for (const item of items) {
    if (item.group_id === null || !groupIds.has(item.group_id)) continue;
    if (sent.has(item.id)) continue;
    kept += 1;
  }
  return kept;
}

// D-259：グループの削除の確認に添える文。中に隠した項目があるときだけ出す
export function unsentGroupItemsNotes(kept: number): string[] {
  return kept > 0 ? [`隠した項目（${kept}件）は残ります。`] : [];
}
