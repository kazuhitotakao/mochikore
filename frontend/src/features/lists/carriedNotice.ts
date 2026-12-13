// D-230（利用者が案から選んだ）：公開リスト詳細（SC-11）で自分の公開リストを削除したら、開いた元の画面へ戻り、
// そこで結果を出す。戻った先の画面（SC-07・SC-10・SC-21）が出たときに1回だけ受け取る。
// メモリだけに持ち、すぐに受け取られなかったもの（戻れなかったときなど）は、後で別の画面に出さないよう捨てる
const CARRY_MS = 10_000;

type CarriedNotice = {
  text: string;
  // 削除した公開リストの公開ID。戻った先のリスト（SC-07）が、読み直しを待たずに公開中の印を外すため
  removedPublicId: number;
};

let carried: (CarriedNotice & { at: number }) | null = null;

export function carryNotice(text: string, removedPublicId: number): void {
  carried = { text, removedPublicId, at: Date.now() };
}

/** 戻った先の画面の最初の値（useState の初めの値）として読む。描くたびに読んでも変わらないよう、ここでは消さない */
export function peekCarriedNotice(): CarriedNotice | null {
  if (carried === null || Date.now() - carried.at > CARRY_MS) return null;
  return { text: carried.text, removedPublicId: carried.removedPublicId };
}

/** 読んだ画面が出たら消し、ほかの画面・次に開いたときに同じ通知を出さない（useEffect で呼ぶ） */
export function clearCarriedNotice(): void {
  carried = null;
}
