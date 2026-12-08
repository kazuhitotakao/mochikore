import { Icon } from "@/components/Icon";

/**
 * D-119：共同編集のリスト（メンバーがいる、または自分がメンバーとして参加している）に付ける「共同編集」の印。
 * 一覧とリストの見出しで、公開状態（PublicBadge）と形をそろえる（D-73）。
 */
export function CollaborativeBadge({ peopleCount }: { peopleCount?: number }) {
  const label =
    peopleCount === undefined ? "共同編集" : `共同編集（${peopleCount}人）`;

  return (
    <span title={label} className="tag-status">
      <Icon name="people" className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * D-138：招待リンクを作って、まだ誰も参加していない自分のリストに付ける「招待中」の印。
 * 「共同編集」と同じ形で、まだ参加者がいないことが分かるよう点線の枠にする。参加したら「共同編集」に変わる。
 */
export function InvitingBadge() {
  return (
    <span title="招待中" className="tag-pending">
      <Icon name="people" className="size-3.5" />
      <span className="sr-only">招待中</span>
    </span>
  );
}
