import { Icon } from "@/components/Icon";

export function RepeatBadge() {
  return (
    <span
      title="繰り返し利用"
      className="inline-flex shrink-0 align-middle text-brand-deep"
    >
      <Icon name="repeat" className="size-4" />
      <span className="sr-only">繰り返し利用</span>
    </span>
  );
}
