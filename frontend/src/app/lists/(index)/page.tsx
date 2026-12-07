import { AppLink } from "@/components/AppLink";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { readAsUser } from "@/features/auth/requireUser";
import { OwnListIndex } from "@/features/lists/OwnListIndex";
import type {
  CombinedViewIndex,
  MyAvatar,
  PackingListIndex,
} from "@/types/api";

// SC-05 自分のリスト一覧
export default async function ListsPage(props: PageProps<"/lists">) {
  const [{ data: lists, meta }, combinedViews, { avatar }] = await Promise.all([
    readAsUser<PackingListIndex>("/lists", "/lists", { includeMeta: true }),
    readAsUser<CombinedViewIndex>("/combined-views", "/lists", {
      includeMeta: true,
    }),
    readAsUser<MyAvatar>("/me/avatar", "/lists"),
  ]);
  const searchParams = await props.searchParams;

  return (
    <main className="flex flex-col gap-6 py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium">自分のリスト</h1>
        <AppLink
          href="/account"
          prefetch={false}
          aria-label="アカウント設定"
          className="tap-target shrink-0 rounded-full transition-[filter] pressed:brightness-90 pressed:duration-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <Avatar src={avatar} size="md" />
        </AppLink>
      </div>

      {searchParams.verified === "1" && (
        <p role="status">メール認証が完了しました。</p>
      )}

      {/* D-148：描くたびに作る印。手元に残した画面を使い回したときに、裏で一覧を読み直す */}
      <OwnListIndex
        lists={lists}
        listSort={meta.list_sort}
        combinedViews={combinedViews.data}
        combinedViewSort={combinedViews.meta.combined_view_sort}
        renderId={crypto.randomUUID()}
      >
        {/* D-73：自分のリストと見分けられるよう、公開リストへの入口は地球の印付きのカードにする */}
        <AppLink
          href="/public/lists"
          prefetch={false}
          className="flex items-center gap-3 card px-4 py-3 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Icon name="public" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">公開リストを探す</span>
            {/* スマホ幅で「自分用／にコピー」と語の途中で折れないよう、読点の後で折り返す */}
            <span className="text-sm text-muted">
              <span className="inline-block">ほかの人のリストを見て、</span>
              <span className="inline-block">自分用にコピーできます</span>
            </span>
          </span>
          <Icon name="chevron" className="size-5 -rotate-90 text-faint" />
        </AppLink>
        <AppLink
          href="/lists/published"
          prefetch={false}
          className="btn-outline self-start"
        >
          自分の公開リスト
        </AppLink>
      </OwnListIndex>
    </main>
  );
}
