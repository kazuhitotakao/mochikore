import { Icon } from "@/components/Icon";

/**
 * D-119：共同編集のリスト（メンバーがいる、または自分がメンバーとして参加している）に付ける「共同編集」の印。
 * 自分のリスト一覧（SC-05）とリストの内容（SC-07）で、「公開中」（PublicBadge）と同じ見た目にする。
 */
export function CollaborativeBadge() {
  return (
    <span className="tag gap-1">
      <Icon name="people" className="size-3.5" />
      共同編集
    </span>
  );
}

/**
 * D-138：招待リンクを作って、まだ誰も参加していない自分のリストに付ける「招待中」の印。
 * 「共同編集」と同じ形で、まだ参加者がいないことが分かるよう点線の枠にする。参加したら「共同編集」に変わる。
 */
export function InvitingBadge() {
  return (
    <span className="tag-pending gap-1">
      <Icon name="people" className="size-3.5" />
      招待中
    </span>
  );
}
