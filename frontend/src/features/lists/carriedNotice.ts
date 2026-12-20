// D-230（利用者が案から選んだ）：公開リスト詳細（SC-11）で自分の公開リストを削除したら、開いた元の画面へ戻り、
// そこで結果を出す。戻った先の画面（SC-07・SC-10・SC-21）が出たときに1回だけ受け取る。
// D-256：公開リスト・限定公開のリストのコピー（SC-07 へ移る）と、まとめ表示（SC-20）の削除（SC-05 へ戻る）の結果も、
// ほかの通知と同じく移った先の画面下に出すため、同じ形で運ぶ。
// メモリだけに持ち、すぐに受け取られなかったもの（戻れなかったときなど）は、後で別の画面に出さないよう捨てる
const CARRY_MS = 10_000;

type Removed = {
  // 削除した公開リストの公開ID（D-230）。戻った先のリスト（SC-07）が、読み直しを待たずに公開中の印を外すため
  removedPublicId?: number;
  // 削除したまとめ表示のID（D-256）。手元に残した一覧（SC-05、D-148）を使い回して戻っても、消したカードを出さないため
  removedCombinedViewId?: number;
};

type CarriedNotice = Removed & { text: string };

let carried: (CarriedNotice & { at: number }) | null = null;

export function carryNotice(text: string, removed: Removed = {}): void {
  carried = { text, ...removed, at: Date.now() };
}

/** 戻った先の画面の最初の値（useState の初めの値）として読む。描くたびに読んでも変わらないよう、ここでは消さない */
export function peekCarriedNotice(): CarriedNotice | null {
  if (carried === null || Date.now() - carried.at > CARRY_MS) return null;
  const { text, removedPublicId, removedCombinedViewId } = carried;
  return { text, removedPublicId, removedCombinedViewId };
}

/** 読んだ画面が出たら消し、ほかの画面・次に開いたときに同じ通知を出さない（useEffect で呼ぶ） */
export function clearCarriedNotice(): void {
  carried = null;
}
