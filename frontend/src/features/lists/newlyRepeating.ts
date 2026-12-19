/**
 * D-246：「全項目に繰り返しを設定」（API-90）で、新しく繰り返し利用になった件数。
 * API-90 はグループの中の全項目の ID を返すので、押した時点で通常だった項目だけを数える
 * （もう繰り返し利用の項目まで数えると、変わっていない分も知らせてしまう）。
 */
export function countNewlyRepeating<
  Item extends { id: number; is_repeating: boolean },
>(itemsBefore: readonly Item[], savedIds: ReadonlySet<number>): number {
  return itemsBefore.filter(
    (item) => !item.is_repeating && savedIds.has(item.id),
  ).length;
}
