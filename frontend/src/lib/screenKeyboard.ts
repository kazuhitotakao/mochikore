// 見えている高さがこれ以上減ったら、画面のキーボードが出ていると見なす（ブラウザの帯の出入りより大きい値）
const KEYBOARD_MIN_PX = 120;

// 前に出ていたキーボードの高さ。アプリを開いている間だけ覚える（端末には保存しない）
let lastKeyboardHeight = 0;

/**
 * 画面のキーボードが出ているか（D-125・D-134）。
 * iPhone の Safari などはキーボードが出ても画面の高さ（innerHeight）が変わらず、見えている範囲（visualViewport）だけが縮む。
 * 指で拡大しているときも見えている高さが減るので、拡大していないときだけキーボードと見なす。
 * 出ていたときは、その高さを次に出るときの見込み（expectedKeyboardHeight）として覚える。
 */
export function isScreenKeyboardOpen(viewport: VisualViewport): boolean {
  const height = window.innerHeight - viewport.height;
  const open = viewport.scale < 1.01 && height >= KEYBOARD_MIN_PX;
  if (open) lastKeyboardHeight = height;
  return open;
}

/**
 * D-134（2026-11-30）：前に出たキーボードの高さ。まだ一度も出ていなければ 0。
 * iPhone の Safari は、キーボードが出きってから見えている範囲の大きさを知らせる（下にアドレスバーがあるとき）ので、
 * 待つと「キーボードに隠れてから動く」「出きった瞬間に一気に縮む」ように見える。前の高さで先に合わせ、届いたら直す。
 */
export function expectedKeyboardHeight(): number {
  return lastKeyboardHeight;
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
