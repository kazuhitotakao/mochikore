import { Icon } from "@/components/Icon";

type Props = {
  likes: number;
  copies: number;
  className?: string;
};

/**
 * D-203：公開リストのいいねと、一度でもコピーした人の数。公開リスト一覧（SC-10）のカード・
 * 自分の公開リスト（SC-21）・自分のリスト一覧（SC-05）の「自分の公開リスト」のカードで同じ形にする。
 * 0 の数は出さない（公開リストが少ないうちに「0」が並ばないように）。両方0なら何も出さない
 */
export function ReactionCounts({ likes, copies, className = "" }: Props) {
  if (likes === 0 && copies === 0) return null;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-2.5 text-sm text-muted tabular-nums ${className}`}
    >
      {likes > 0 && (
        <span className="inline-flex items-center gap-1">
          <Icon name="heart" className="size-4" />
          <span className="sr-only">いいね</span>
          {likes}
        </span>
      )}
      {copies > 0 && (
        <span className="inline-flex items-center gap-1">
          <Icon name="copy" className="size-4" />
          {copies}
          <span className="sr-only">人がコピー</span>
        </span>
      )}
    </span>
  );
}
