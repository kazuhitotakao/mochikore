// 見えている高さがこれ以上減ったら、画面のキーボードが出ていると見なす（ブラウザの帯の出入りより大きい値）
const KEYBOARD_MIN_PX = 120;

// 前にキーボードが出ていたときの、見えている範囲の高さ（キーボードの上端まで）。アプリを開いている間だけ覚える
let lastVisibleHeight = 0;

/**
 * 画面のキーボードが出ているか（D-125・D-134）。
 * iPhone の Safari などはキーボードが出ても画面の高さ（innerHeight）が変わらず、見えている範囲（visualViewport）だけが縮む。
 * 指で拡大しているときも見えている高さが減るので、拡大していないときだけキーボードと見なす。
 * 出ていたときは、見えている範囲の高さを次に出るときの見込み（expectedVisibleHeight）として覚える。
 */
export function isScreenKeyboardOpen(viewport: VisualViewport): boolean {
  const open =
    viewport.scale < 1.01 &&
    window.innerHeight - viewport.height >= KEYBOARD_MIN_PX;
  if (open) lastVisibleHeight = viewport.height;
  return open;
}

/**
 * D-134（2026-11-30）：前にキーボードが出ていたときの、見えている範囲の高さ。まだ一度も出ていなければ 0。
 * iPhone の Safari は、キーボードが出きってから見えている範囲の大きさを知らせる（下にアドレスバーがあるとき）ので、
 * 待つと「キーボードに隠れてから動く」「出きった瞬間に一気に縮む」ように見える。前の高さで先に合わせ、届いたら直す。
 * キーボードの高さ（innerHeight との差）ではなく見えている高さを覚えるのは、キーボードの出入りで innerHeight が
 * 変わる端末でも、見込みがずれて上げすぎないようにするため（利用者の報告：上がってから下がる）。
 */
export function expectedVisibleHeight(): number {
  return lastVisibleHeight;
}

/** 文字を入れる欄か（画面のキーボードが出る欄） */
export function isTextField(element: Element | null): element is HTMLElement {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement &&
      ["text", "search", "email", "url", "tel", "password", "number"].includes(
        element.type,
      ))
  );
}
