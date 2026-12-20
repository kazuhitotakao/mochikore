/**
 * D-143（利用者の指示）：ダイアログを開いたときは、ボタン・選択肢・入力欄にカーソルを置かず、ダイアログそのものに置く。
 * ブラウザの showModal は最初の項目へカーソルを移し、スマホでも枠の線が出る（「チェックの動き」の「通常」など）。
 * 入力欄のあるダイアログでも、勝手にカーソルが入らないようにする。Tab では最初の項目へ移れる。
 * 確認のダイアログ（ConfirmDialog、共通5）と同じやり方。
 */
export function openModal(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return;
  // ダイアログ自体にカーソルを置けるようにする（Tab では止まらない）。枠の線は出さない。
  // クラスで足すと、開いた後に className を変えるダイアログ（チェックの履歴の読み込み、D-249）で
  // React に消され、ブラウザの枠の線（iPhone では青）が出るので、style に持つ
  dialog.tabIndex = -1;
  dialog.style.outline = "none";
  dialog.showModal();
  dialog.focus({ preventScroll: true });
}
