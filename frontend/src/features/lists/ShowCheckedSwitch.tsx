import { SwitchIndicator } from "@/components/SwitchIndicator";

type Props = {
  id?: string;
  on: boolean;
  // チェック済みの持ち物の件数
  count: number;
  disabled?: boolean;
  // sm：14pxの文字と小さめのスイッチにする（SC-09 の「←」の行、利用者の指示）
  size?: "md" | "sm";
  // end：右端にそろえる（SC-09、利用者の指示）。既定は左端
  align?: "start" | "end";
  // その画面だけの余白の調整
  className?: string;
  onToggle: () => void;
};

/**
 * 「チェック済みを表示（n件）」のオン・オフのスイッチ（D-94・D-95）。グループ整理（SC-09）の「←」の行に置く。
 * 自分のリストの内容（SC-07）・まとめ表示は、チェック欄と同じ四角と件数だけの ShowCheckedToggle（D-139）。同じ動きにする。
 * 画面の表示だけを変え、通信はしない。読み上げは文字とオン・オフ（role="switch"・aria-checked）で伝える。
 */
export function ShowCheckedSwitch({
  id,
  on,
  count,
  disabled = false,
  size = "md",
  align = "start",
  className = "",
  onToggle,
}: Props) {
  const small = size === "sm";
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      disabled={disabled}
      // 押せる範囲は44px以上（D-73）。横に広げず、文字とスイッチの幅だけにする
      className={`group flex min-h-11 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${align === "end" ? "self-end" : "self-start"} ${small ? "gap-2 text-sm" : "gap-3"} ${className}`}
    >
      {/* D-132：チェックを付けた空のグループだけを隠しているときは、持ち物が0件なので件数を出さない */}
      <span>チェック済みを表示{count > 0 && `（${count}件）`}</span>
      <SwitchIndicator on={on} size={size} />
    </button>
  );
}
