import { Icon } from "@/components/Icon";

type Props = {
  onClick: () => void;
  // 送信中など、下の「キャンセル」「閉じる」が押せない間は同じく押せなくする
  disabled?: boolean;
  // 写真を出す暗い地の上に置くとき（SC-22-2）。印を明るくする
  onDark?: boolean;
};

// D-299（利用者の指示）：ダイアログの見出しの右に置く「×」。動きは下の「キャンセル」「閉じる」と同じで、下のボタンも残す。
// 短い確認（ConfirmDialog）にも同じ形で置く（D-301）。読み上げでは「閉じる」。
// 押せる範囲は44px四方（D-73）。見出しの行の高さを変えないよう、上下と右へ8pxずつはみ出して置く
// （見出しを包む行は flex items-start にし、見出しが2行になっても1行目の右に出す）
export function DialogCloseButton({
  onClick,
  disabled,
  onDark = false,
}: Props) {
  return (
    <button
      type="button"
      aria-label="閉じる"
      onClick={onClick}
      disabled={disabled}
      className={`-my-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg disabled:opacity-50 ${
        onDark
          ? "text-background hover:bg-background/10 pressed:bg-background/25"
          : "text-muted press hover:bg-sunken"
      }`}
    >
      <Icon name="close" className="size-6" />
    </button>
  );
}
