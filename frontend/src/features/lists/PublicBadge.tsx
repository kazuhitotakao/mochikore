import { Icon } from "@/components/Icon";

type Props = {
  mode?: "general" | "limited";
  // D-158（利用者の指示）：まとめ表示（SC-20）のリストの見出しでは、名前の幅を空けるため地球のアイコンだけの丸にする
  // （共同編集・招待中の印と同じ形、D-154）。読み上げとマウスを重ねたときは「公開中」
  compact?: boolean;
};

/**
 * D-73（利用者の指示）：公開リストがあるときに付ける「公開中」の印。自分のリスト一覧（SC-05）と
 * リストの内容（SC-07）で同じ見た目にする。非公開はふつうの状態なので、印を出さない。
 */
export function PublicBadge({ compact = false, mode = "general" }: Props) {
  const label = mode === "limited" ? "限定公開" : "一般公開";
  const icon = mode === "limited" ? "link" : "public";
  if (compact) {
    return (
      <span title={label} className="tag size-6 shrink-0 justify-center p-0">
        <Icon name={icon} className="size-3.5" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span className="tag gap-1">
      <Icon name={icon} className="size-3.5" />
      {label}
    </span>
  );
}
