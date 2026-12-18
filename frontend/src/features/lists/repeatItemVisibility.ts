export function repeatItemVisibility<Item extends { is_repeating: boolean }>(
  items: readonly Item[],
  isInRepeatGroup: (item: Item) => boolean,
  hidden: boolean,
) {
  // 繰り返しグループの中身は、見出しを隠すので項目として重ねて数えない。
  const individualCount = items.filter(
    (item) => item.is_repeating && !isInRepeatGroup(item),
  ).length;

  return {
    individualCount,
    isHidden: (item: Item) =>
      hidden && (item.is_repeating || isInRepeatGroup(item)),
  };
}
