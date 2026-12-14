type Props = {
  id?: string;
  on: boolean;
  // 読み上げとマウスを重ねたときに伝えるチェック済みの件数
  count: number;
  // D-232：繰り返し利用のグループの見出しに置くときのグループ名。読み上げの文を「〇〇のチェック済みを表示」にする
  groupName?: string;
  // その画面だけの余白の調整
  className?: string;
  // 項目を整理（SC-09）で、保存・ドラッグ・選んでいる間は押せなくする（D-231）
  disabled?: boolean;
  onToggle: () => void;
};

/**
 * D-139（利用者の指示）：自分のリストの内容（SC-07）のリスト名の行の右端と、まとめ表示（SC-20）の
 * 各リストの見出しに置く「チェック済みを表示」の切り替え。見出しをすっきりさせるため、持ち物のチェック欄と同じ四角だけを出す。
 * 隠している間はチェックなしの四角、表示中はチェックありの四角に薄い緑の地を付ける。
 * 読み上げとマウスを乗せたときの文は「チェック済みを表示（n件）」で、オン・オフは role="switch" で伝える。
 * 画面の表示だけを変え、通信はしない。隠すものがないときは出さない（ListDetail が決める、D-139）。
 * D-231（利用者の指示）：項目を整理（SC-09）の「←」の行でも、繰り返し利用のグループの表示の切り替えと並べて使う。
 * D-232（利用者の指示）：繰り返し利用のグループの見出しにも、そのグループだけの切り替えとして置く。
 * 見出しは薄い緑の地なので、表示中の地は白にして見分ける
 */
export function ShowCheckedToggle({
  id,
  on,
  count,
  groupName,
  className = "",
  disabled = false,
  onToggle,
}: Props) {
  // D-132：チェック済みの空グループだけがあるときは、読み上げとタイトルでも件数を省く
  const label = `${groupName === undefined ? "" : `${groupName}の`}チェック済みを表示${count > 0 ? `（${count}件）` : ""}`;
  const onHeading = groupName !== undefined;
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      onClick={onToggle}
      disabled={disabled}
      // 押せる範囲は44px四方以上（D-73）。見える形は中で小さく描いて右端をそろえる
      className={`group flex min-h-11 min-w-11 items-center justify-end rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${className}`}
    >
      <span
        className={`flex h-7 items-center rounded-lg px-1.5 transition-colors ${
          on
            ? `text-brand-deep group-pressed:bg-press-soft ${onHeading ? "bg-background" : "bg-brand-soft"}`
            : `text-muted ${onHeading ? "group-hover:bg-background/70 group-pressed:bg-press-soft" : "group-hover:bg-sunken group-pressed:bg-sand"}`
        } group-pressed:duration-0`}
      >
        <span
          aria-hidden="true"
          className={`check-square large:size-6 xlarge:size-7 ${on ? "check-square-on" : ""}`}
        />
      </span>
    </button>
  );
}
