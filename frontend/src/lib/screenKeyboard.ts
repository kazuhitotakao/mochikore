// 見えている高さがこれ以上減ったら、画面のキーボードが出ていると見なす（ブラウザの帯の出入りより大きい値）
const KEYBOARD_MIN_PX = 120;

/**
 * 画面のキーボードが出ているか（D-125・D-134）。
 * iPhone の Safari などはキーボードが出ても画面の高さ（innerHeight）が変わらず、見えている範囲（visualViewport）だけが縮む。
 * 指で拡大しているときも見えている高さが減るので、拡大していないときだけキーボードと見なす。
 */
export function isScreenKeyboardOpen(viewport: VisualViewport): boolean {
  return (
    viewport.scale < 1.01 &&
    window.innerHeight - viewport.height >= KEYBOARD_MIN_PX
  );
}
