// 押すとダイアログを開くもの（カーソルを置けるもの）
const PRESSABLE =
  'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

// 指・マウスで最後に押したもの。その後にキーを押したら忘れる（キーボードで開いたときは、カーソルのある所が開いた元）。
// Safari はボタンを押してもカーソルを移さない（外側にカーソルを置ける枠があれば、そこへ移す。並べ替えできる行・
// 外側のダイアログなど）ので、カーソルの場所だけでは開いた元が分からない
let pressed: HTMLElement | null = null;

type Opened = { dialog: HTMLDialogElement; opener: HTMLElement | null };
// openModal で開いたダイアログと、その開いた元（開いた順）。閉じたものは、次に開くとき・Esc のときに捨てる
let opened: Opened[] = [];

function isOpen({ dialog }: Opened): boolean {
  return dialog.open && dialog.isConnected;
}

// Esc で閉じるのは、いちばん上（最後に開いた）のダイアログだけ
function topOpened(): Opened | undefined {
  opened = opened.filter(isOpen);
  return opened[opened.length - 1];
}

// 今から開くダイアログの、開いた元。指・マウスで押したもの、キーボードで開いたときはカーソルのある所
function openerNow(): HTMLElement | null {
  if (pressed?.isConnected) return pressed;
  const active = document.activeElement as HTMLElement | null;
  return active && active !== document.body ? active : null;
}

// Esc で閉じていたら、開いた元へカーソルを戻す。閉じなかったとき（送信中・中のメニューだけを閉じた・確認を重ねた）と、
// もうどこかにカーソルがあるとき（「…」を開き直して選んだ項目に置いた、D-189。ブラウザが元へ戻した）は動かさない
function returnFocusIfClosed(entry: Opened) {
  if (isOpen(entry)) return;
  const active = document.activeElement;
  if (active && active !== document.body) return;
  if (entry.opener?.isConnected) entry.opener.focus();
}

/**
 * D-297（利用者の指示）：Esc で閉じたダイアログは、開いた元のボタンへカーソルを戻す。
 * ほとんどのダイアログは閉じると画面から外すので、ブラウザは元へ戻さず、カーソルがどこにもなくなる
 * （次の Tab がページの先頭から始まる）。Esc はキーボードの操作なので、指で押しただけで枠が出ることはない（D-189）。
 * 「…」の項目から開いたダイアログは、開いた元の項目がもうないので、今までどおり「…」を開き直す側（reopenMenu）に任せる
 */
function onEscape() {
  const top = topOpened();
  if (!top) return;
  // 閉じるかどうかは画面の側が決める（この後の cancel で閉じる）ので、その処理が終わってから確かめる。
  // 閉じた後にカーソルを置く処理（確認を閉じる・「…」を開き直す）が次の描画になる場合に備えて、もう一度確かめる
  setTimeout(() => {
    returnFocusIfClosed(top);
    requestAnimationFrame(() => returnFocusIfClosed(top));
  }, 0);
}

/**
 * Esc はブラウザに任せず、いちばん上のダイアログへ cancel として自分で届ける。閉じるかは、今までどおり各画面の onCancel が決める。
 * Chrome は、閉じるのを続けて止めると（「…」のメニューだけを閉じた・送信中）、次の Esc では止めさせずに閉じる。
 * 画面は開いたつもりのままなので、もう開き直せず、送信の失敗の理由も見えなくなる（SC-07-26・SC-08 など）
 */
function sendEscape(event: KeyboardEvent) {
  // 中の欄や一覧が受けた Esc（カテゴリーの一覧など）は届けない。日本語の変換中は、ブラウザに任せる
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (event.isComposing || event.keyCode === 229) return;
  const top = topOpened();
  if (!top) return;
  event.preventDefault();
  const cancel = new Event("cancel", { cancelable: true });
  if (top.dialog.dispatchEvent(cancel)) top.dialog.close();
}

let watching = false;

/**
 * 開いた元を決める・Esc で戻すために、押したものとキーを見張り始める（画面に1組だけ）。
 * ふだんは読み込んだときに始まる。テストでは直接呼ぶ。
 * ダイアログではなく window で受ける（中のボタンが消えてカーソルがどこにもないときの Esc も、ダイアログを閉じるため）
 */
export function watchInput() {
  if (watching) return;
  watching = true;
  window.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target as Element | null;
      pressed = target?.closest?.<HTMLElement>(PRESSABLE) ?? null;
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      pressed = null;
      if (event.key === "Escape") onEscape();
    },
    true,
  );
  // 並べ替え（dnd-kit）・メニュー・入力欄が Esc を受けた後に届くよう、最後に受ける
  window.addEventListener("keydown", sendEscape);
}
// ダイアログを開く前の押す操作から覚えられるよう、読み込んだときに始める
if (typeof window !== "undefined") watchInput();

/**
 * D-143（利用者の指示）：ダイアログを開いたときは、ボタン・選択肢・入力欄にカーソルを置かず、ダイアログそのものに置く。
 * ブラウザの showModal は最初の項目へカーソルを移し、スマホでも枠の線が出る（「チェックの動き」の「通常」など）。
 * 入力欄のあるダイアログでも、勝手にカーソルが入らないようにする。Tab では最初の項目へ移れる。
 * 確認のダイアログ（ConfirmDialog、共通5）と同じやり方。
 * D-297：Esc で閉じたら、開いた元へカーソルを戻す（onEscape）
 */
export function openModal(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return;
  // 開くとカーソルがダイアログへ移るので、その前に開いた元を覚える
  const opener = openerNow();
  // ダイアログ自体にカーソルを置けるようにする（Tab では止まらない）。枠の線は出さない。
  // クラスで足すと、開いた後に className を変えるダイアログ（チェックの履歴の読み込み、D-249）で
  // React に消され、ブラウザの枠の線（iPhone では青）が出るので、style に持つ
  dialog.tabIndex = -1;
  dialog.style.outline = "none";
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  opened = opened.filter(isOpen);
  opened.push({ dialog, opener });
}
