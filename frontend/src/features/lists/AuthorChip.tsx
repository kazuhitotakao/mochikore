import { Icon } from "@/components/Icon";

type Props = {
  name: string;
  // 公開リスト一覧（SC-10）のカードでは1行に収め、長い名前は「…」で省く（全文は詳細で出す）
  singleLine?: boolean;
  className?: string;
};

/**
 * D-32：一般公開で所有者が表示を選んだときの表示名。公開リスト一覧（SC-10）のカードの右下（カテゴリーと同じ行）と、
 * 公開リスト詳細（SC-11）の「←」の行で同じ形にする（利用者の指示：地の文ではなく、やわらかいボタン風に）。
 * 押しても何も起きないので button にはせず、押したときの色も付けない
 */
export function AuthorChip({
  name,
  singleLine = false,
  className = "",
}: Props) {
  return (
    <span
      title={singleLine ? name : undefined}
      className={`tag-author ${className}`}
    >
      <Icon name="person" className="size-3.5 text-muted" />
      <span className="sr-only">公開した人：</span>
      <span className={`min-w-0 ${singleLine ? "truncate" : ""}`}>{name}</span>
    </span>
  );
}
