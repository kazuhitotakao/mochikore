export function repeatItemVisibility<
  Item extends { is_repeating: boolean },
  Section,
>(items: readonly Item[], sectionOf: (item: Item) => Section, hidden: boolean) {
  const containingRepeat = new Set<Section>();
  const containingOther = new Set<Section>();
  let itemCount = 0;

  for (const item of items) {
    if (item.is_repeating) {
      itemCount += 1;
      if (hidden) containingRepeat.add(sectionOf(item));
    } else if (hidden) {
      containingOther.add(sectionOf(item));
    }
  }

  return {
    itemCount,
    isHidden: (item: Item) => hidden && item.is_repeating,
    // 繰り返しの項目だけが入った区切りを隠す。空の区切りは見出しを残す。
    hiddenSections: new Set(
      [...containingRepeat].filter((section) => !containingOther.has(section)),
    ),
  };
}
