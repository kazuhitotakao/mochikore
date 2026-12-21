/**
 * D-259（利用者が案から選んだ）：グループを消すとき、送らない項目（見えていない非表示の項目、D-250）の数。
 * Laravel（API-38）は、みんなで共有のグループに残った項目を未分類へ移して残し（D-250）、
 * 「自分だけ」のグループに残った項目は一緒に消す（ほかのメンバーに見せないため、D-236）。画面の反映（ListDetail の
 * handleBulkDeleted）と同じ分け方で数え、確認に行き先を添える
 */
export function unsentGroupItems(
  items: readonly { id: number; group_id: number | null }[],
  groups: readonly { id: number; is_private: boolean }[],
  sentItemIds: readonly number[],
  groupIds: ReadonlySet<number>,
): { kept: number; deleted: number } {
  const sent = new Set(sentItemIds);
  const privateIds = new Set(
    groups
      .filter((group) => groupIds.has(group.id) && group.is_private)
      .map((group) => group.id),
  );
  let kept = 0;
  let deleted = 0;
  for (const item of items) {
    if (item.group_id === null || !groupIds.has(item.group_id)) continue;
    if (sent.has(item.id)) continue;
    if (privateIds.has(item.group_id)) deleted += 1;
    else kept += 1;
  }
  return { kept, deleted };
}

// D-259：グループの削除の確認に添える文。中に非表示の項目があるときだけ出す
export function unsentGroupItemsNotes({
  kept,
  deleted,
}: {
  kept: number;
  deleted: number;
}): string[] {
  const notes: string[] = [];
  if (deleted > 0) notes.push(`非表示の項目（${deleted}件）も削除されます。`);
  if (kept > 0) notes.push(`非表示の項目（${kept}件）は残ります。`);
  return notes;
}
