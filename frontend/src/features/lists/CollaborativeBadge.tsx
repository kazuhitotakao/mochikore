import { Icon } from "@/components/Icon";

type Props = {
  // D-154（利用者が選んだ）：まとめ表示（SC-20）のリストの見出しでは、名前の幅を空けるため人のアイコンだけの丸にする。
  // 読み上げとマウスを重ねたときは、今までどおりの言葉にする
  compact?: boolean;
};

/**
 * D-119：共同編集のリスト（メンバーがいる、または自分がメンバーとして参加している）に付ける「共同編集」の印。
 * 自分のリスト一覧（SC-05）とリストの内容（SC-07）で、「公開中」（PublicBadge）と同じ見た目にする。
 */
export function CollaborativeBadge({ compact = false }: Props) {
  if (compact) {
    return (
      <span title="共同編集" className="tag size-6 shrink-0 justify-center p-0">
        <Icon name="people" className="size-3.5" />
        <span className="sr-only">共同編集</span>
      </span>
    );
  }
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
export function InvitingBadge({ compact = false }: Props) {
  if (compact) {
    return (
      <span
        title="招待中"
        className="tag-pending size-6 shrink-0 justify-center p-0"
      >
        <Icon name="people" className="size-3.5" />
        <span className="sr-only">招待中</span>
      </span>
    );
  }
  return (
    <span className="tag-pending gap-1">
      <Icon name="people" className="size-3.5" />
      招待中
    </span>
  );
}
