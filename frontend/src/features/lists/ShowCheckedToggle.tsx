type Props = {
  id?: string;
  on: boolean;
  // チェック済みとして隠す持ち物の件数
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
 * 各リストの見出しに置く「チェック済みを表示（n件）」の切り替え。文字とスイッチをやめ、持ち物のチェック欄と同じ
 * 四角と件数だけにして目立たせない。隠している間はチェックなしの四角と灰色の件数、表示中はチェックありの四角と
 * 緑の件数に薄い緑の地。四角と件数を含むボタン全体を押せる。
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
  // D-132：チェックを付けた空のグループだけを隠しているときは、持ち物が0件なので件数を出さない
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
      // 押せる範囲は44px四方以上（D-73）。見える形は中で小さく描き、件数の有無にかかわらず右端をそろえる
      className={`group flex min-h-11 min-w-11 items-center justify-end rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${className}`}
    >
      <span
        className={`flex h-7 items-center gap-1 rounded-lg px-1.5 text-sm transition-colors ${
          on
            ? `text-brand-deep group-pressed:bg-press-soft ${onHeading ? "bg-background" : "bg-brand-soft"}`
            : `text-muted ${onHeading ? "group-hover:bg-background/70 group-pressed:bg-press-soft" : "group-hover:bg-sunken group-pressed:bg-sand"}`
        } group-pressed:duration-0`}
      >
        {/* Noto Sans JP の数字は行の真ん中より少し下に描かれるので、四角を0.5px下げて件数の字面とそろえる */}
        <span
          aria-hidden="true"
          className={`check-square translate-y-[0.5px] large:size-6 xlarge:size-7 ${on ? "check-square-on" : ""}`}
        />
        {count > 0 && (
          <span aria-hidden="true" className="tabular-nums">
            {count}
          </span>
        )}
      </span>
    </button>
  );
}
