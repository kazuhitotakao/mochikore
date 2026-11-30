// 見えている高さがこれ以上減ったら、画面のキーボードが出ていると見なす（ブラウザの帯の出入りより大きい値）
const KEYBOARD_MIN_PX = 120;

// 前にキーボードが出ていたときの、見えている範囲の高さ（キーボードの上端まで）。アプリを開いている間だけ覚える
let lastVisibleHeight = 0;

/**
 * D-134（2026-12-01、実機の記録で確かめた）：キーボードを除かない、画面全体の高さ。
 * iPhone（ホーム画面から開いたとき）は、キーボードが出ている間にページの下の方までスクロールすると innerHeight が縮む
 * （ページの残りの高さになる。647px が 311px まで）。documentElement.clientHeight は変わらないので、大きい方を使う
 * （Safari でアドレスバーが縮んでいるときは innerHeight の方が大きい）。
 */
export function fullViewportHeight(): number {
  return Math.max(window.innerHeight, document.documentElement.clientHeight);
}

/**
 * 画面のキーボードが出ているか（D-125・D-134）。
 * iPhone の Safari などはキーボードが出ても画面の高さが変わらず、見えている範囲（visualViewport）だけが縮む。
 * 指で拡大しているときも見えている高さが減るので、拡大していないときだけキーボードと見なす。
 * 出ていたときは、見えている範囲の高さを次に出るときの見込み（expectedVisibleHeight）として覚える。
 */
export function isScreenKeyboardOpen(viewport: VisualViewport): boolean {
  const open =
    viewport.scale < 1.01 &&
    fullViewportHeight() - viewport.height >= KEYBOARD_MIN_PX;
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

// getBoundingClientRect の位置が、見えている範囲（visual viewport）を基準にしている端末か。分かるまでは null
let rectsFollowVisibleArea: boolean | null = null;
// 見分けるのに要る、見えている範囲のずれの大きさ
const PAN_TO_TELL_PX = 8;

/**
 * D-134（2026-12-01、実機の記録で確かめた）：getBoundingClientRect の位置が、見えている範囲を基準にしている端末か。
 * 決まりでは getBoundingClientRect は画面全体（layout viewport）が基準で、見えている範囲はそこから offsetTop だけ下にある。
 * ところが iPhone は、キーボードが出ている間に画面が動くと offsetTop は増えるのに、getBoundingClientRect と scrollY は
 * 見えている範囲が基準のまま（scrollY と pageTop が同じ）。そこへ offsetTop を足すと、ずれの分（280px など）だけ余裕が
 * あると数えてしまい、Enter で続けて足しても画面を動かさない（次の追加欄がキーボードの上のバーに隠れる、利用者の報告）。
 * ずれているときに、scrollY と pageTop が同じか（iPhone）、offsetTop だけ違うか（決まりどおり）で見分ける。
 * 動いた直後は値がそろわないことがあるので、そろっているときにだけ覚え、そろわないときは前に覚えた方を使う。
 * まだ分からないときの見立ては、WebKit（iPhone・iPad のブラウザ。GestureEvent を持つ）かどうか。
 */
export function rectsFollowVisibleAreaHere(viewport: VisualViewport): boolean {
  const pan = viewport.offsetTop;
  if (pan >= PAN_TO_TELL_PX) {
    const gap = viewport.pageTop - window.scrollY;
    if (Math.abs(gap) < 1.5) rectsFollowVisibleArea = true;
    else if (Math.abs(gap - pan) < 1.5) rectsFollowVisibleArea = false;
  }
  return rectsFollowVisibleArea ?? "GestureEvent" in window;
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
