import type { DraftGroup } from "./draft";

// D-300（利用者が案から選んだ）：項目を整理（SC-09）でたたんだ丸の決まり。
// 保存してあるグループはIDで端末に覚え（features/lists/useCollapsedGroups.ts。SC-07 の記録とは別、D-110）、
// まだ保存していない丸（IDがない）は、この画面の間だけ key で持つ。開閉は表示だけで、分類の下書き（D-59）には入れない

/** 今の下書きで、たたんでいる丸の key */
export function collapsedKeys(
  groups: readonly DraftGroup[],
  rememberedIds: ReadonlySet<number>,
  unsavedKeys: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    groups
      .filter((group) =>
        group.id === null
          ? unsavedKeys.has(group.key)
          : rememberedIds.has(group.id),
      )
      .map((group) => group.key),
  );
}

/** keys の丸を、端末に覚えるもの（IDがある）と、この画面の間だけ持つもの（まだ保存していない）に分ける */
export function splitByMemory(
  groups: readonly DraftGroup[],
  keys: readonly string[],
): { ids: number[]; unsaved: string[] } {
  const wanted = new Set(keys);
  const ids: number[] = [];
  const unsaved: string[] = [];
  for (const group of groups) {
    if (!wanted.has(group.key)) continue;
    if (group.id === null) unsaved.push(group.key);
    else ids.push(group.id);
  }
  return { ids, unsaved };
}

/**
 * 保存できたとき（API-30）に、たたんでいた新しい丸へ付いたグループのID。
 * 次に開いたときもたたんでおけるよう、端末に覚える。key に合うIDがなければ入れない
 */
export function savedCollapsedIds(
  unsavedKeys: ReadonlySet<string>,
  groupKeyMap: Readonly<Record<string, number>> | undefined,
): number[] {
  if (!groupKeyMap) return [];
  return [...unsavedKeys].flatMap((key) => {
    const id = groupKeyMap[key];
    return Number.isSafeInteger(id) && id > 0 ? [id] : [];
  });
}
