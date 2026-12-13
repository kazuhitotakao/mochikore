import { Icon } from "@/components/Icon";

type Props = {
  // 繰り返し利用のグループを出しているか
  shown: boolean;
  // 繰り返し利用のグループの数
  count: number;
  // その画面だけの余白の調整
  className?: string;
  // 項目を整理（SC-09）で、保存・ドラッグ・選んでいる間は押せなくする（D-231）
  disabled?: boolean;
  onToggle: () => void;
};

/**
 * D-195（利用者が案から選んだ）：リストの内容（SC-07）のリスト名の行と、まとめ表示（SC-20）の各リストの見出しで、
 * 「チェック済みを表示」（ShowCheckedToggle、D-139）の左に置く、繰り返し利用のグループの表示の切り替え。
 * 同じ形（高さ28pxの角丸、押せる範囲44px）にし、表示中は薄い緑の地に緑のくり返しの矢印、
 * 隠している間は灰色の斜線を引いた矢印（D-194 の「通常に戻す」と同じ）と隠したグループの数。
 * 読み上げとマウスを乗せたときの文は「繰り返し利用のグループを表示（n個）」で、オン・オフは role="switch" で伝える。
 * 画面の表示だけを変え、通信はしない。繰り返し利用のグループがないときは出さない（ListDetail が決める）。
 * D-231（利用者が案から選んだ）：項目を整理（SC-09）の「←」の行にも置き、SC-07 と同じ値を切り替える。
 */
export function RepeatGroupsToggle({
  shown,
  count,
  className = "",
  disabled = false,
  onToggle,
}: Props) {
  const label = `繰り返し利用のグループを表示（${count}個）`;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={shown}
      aria-label={label}
      title={label}
      onClick={onToggle}
      disabled={disabled}
      // 押せる範囲は44px四方以上（D-73）。見える形は中で小さく描き、右の「チェック済みを表示」に寄せる
      className={`group flex min-h-11 min-w-11 items-center justify-end rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${className}`}
    >
      <span
        className={`flex h-7 items-center gap-1 rounded-lg px-1.5 text-sm transition-colors ${shown ? "bg-brand-soft text-brand-deep group-pressed:bg-press-soft" : "text-muted group-hover:bg-sunken group-pressed:bg-sand"} group-pressed:duration-0`}
      >
        {/* 大きさは「チェック済みを表示」の四角と同じ（文字の大きさに合わせる、D-135） */}
        <Icon
          name={shown ? "repeat" : "repeat-off"}
          className="size-5 large:size-6 xlarge:size-7"
        />
        {!shown && (
          <span aria-hidden="true" className="tabular-nums">
            {count}
          </span>
        )}
      </span>
    </button>
  );
}
