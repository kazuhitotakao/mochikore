type Props = {
  on: boolean;
  // sm：14pxの文字に並べる小さめのスイッチ（SC-09 の「すべてたたむ」、利用者の指示）
  size?: "md" | "sm";
};

/**
 * オン・オフのスイッチの見た目（利用者の指示、D-73）。オンは緑でつまみが右、オフは灰色でつまみが左。
 * 色だけでなく、つまみの位置でも状態を示す。押す操作と読み上げ（role="switch"・aria-checked）は、
 * 使う側のボタンに付ける。D-151：使う側のボタンに group を付けると、押している間は溝を一段濃くする。SC-06・SC-07 の公開設定（VisibilitySwitch・「…」の「リストを公開」）と、SC-09 の「すべてたたむ」で使う（チェック済みの表示は SC-09 も ShowCheckedToggle、D-231）。
 */
export function SwitchIndicator({ on, size = "md" }: Props) {
  const small = size === "sm";
  return (
    <span
      aria-hidden="true"
      // D-73：Noto Sans JPの字面は行の中央より少し下にあるため、スイッチも1px下げて見た目をそろえる。
      className={`relative inline-flex translate-y-px shrink-0 items-center rounded-full motion-safe:transition-colors ${small ? "h-5 w-9" : "h-7 w-12"} ${on ? "bg-brand group-pressed:bg-press-brand" : "bg-line-strong group-pressed:bg-press-line"} group-pressed:duration-0`}
    >
      <span
        className={`rounded-full bg-white shadow-sm motion-safe:transition-transform ${small ? "size-4" : "size-6"} ${on ? (small ? "translate-x-4.5" : "translate-x-5.5") : "translate-x-0.5"}`}
      />
    </span>
  );
}
