import { Icon } from "@/components/Icon";

type Props = {
  mode?: "general" | "limited";
};

/**
 * D-73：一般公開は地球、限定公開は鎖のアイコンで示し、一覧と見出しで形をそろえる。
 */
export function PublicBadge({ mode = "general" }: Props) {
  const label = mode === "limited" ? "限定公開" : "一般公開";
  const icon = mode === "limited" ? "link" : "public";
  return (
    <span title={label} className="tag-status">
      <Icon name={icon} className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
