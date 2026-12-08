// D-146・D-150：持ち物のチェック・名前とメモの編集・削除の保存は、リストごとに押した順に1つずつ送る。
// 順番が入れ替わると、削除の後に届いたチェック・編集が404になる。画面を離れて戻っても（まとめ表示との行き来も）
// 同じ順番に並ぶよう、画面の部品ではなくここに持つ。追加（D-149）は行が保存できるまで押せないので、別に送る（unsavedItems）
const queues = new Map<number, Promise<void>>();

export function waitForItemSaves(listId: number): Promise<void> {
  return queues.get(listId) ?? Promise.resolve();
}

export function enqueueItemSave(
  listId: number,
  save: () => Promise<void>,
): void {
  // 送るものはそれぞれ失敗を自分で扱うので、前の保存が失敗しても次は送る。
  // 思わぬ例外が起きても、そのリストの後の保存まで止めない
  const next = (queues.get(listId) ?? Promise.resolve()).then(save);
  queues.set(
    listId,
    next.catch(() => undefined),
  );
}
