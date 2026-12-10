import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";
import type { PublicListsSummary } from "@/types/api";
import { ReactionCounts } from "./ReactionCounts";

type Props = {
  summary: PublicListsSummary;
  // 公開した直後に戻ったとき、一覧の読み直し（D-148）を待たずに公開済みとして出す
  published: boolean;
};

/**
 * D-204：自分のリスト一覧（SC-05）の下の「自分の公開リスト」（SC-21）への入口。
 * まだ公開していない人には、公開を誘う一言を出す。公開済みの人には、いいねとコピーした人の合計を出す（D-203）
 */
export function MyPublicListsCard({ summary, published }: Props) {
  return (
    <AppLink
      href="/lists/published"
      prefetch={false}
      className="flex items-center gap-3 card px-4 py-3 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
        <Icon name="heart" />
      </span>
      {published ? (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium">自分の公開リスト</span>
          <ReactionCounts
            likes={summary.likes_count}
            copies={summary.copies_count}
          />
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">リストを公開してみよう</span>
          {/* スマホ幅で語の途中で折れないよう、「リストが」の後で折り返す */}
          <span className="text-sm text-muted">
            <span className="inline-block">あなたのリストが</span>
            <span className="inline-block">誰かの役に立つかも</span>
          </span>
        </span>
      )}
      <Icon name="chevron" className="size-5 -rotate-90 text-faint" />
    </AppLink>
  );
}
