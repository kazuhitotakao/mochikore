import { AppLink } from "@/components/AppLink";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { readAsUser } from "@/features/auth/requireUser";
import { OwnListIndex } from "@/features/lists/OwnListIndex";
import { MAX_LISTS } from "@/features/lists/validation";
import type {
  CombinedViewIndex,
  MyAvatar,
  PackingListIndex,
} from "@/types/api";

// SC-05 自分のリスト一覧
export default async function ListsPage(props: PageProps<"/lists">) {
  // D-19：メール未認証なら Laravel が403を返し、SC-04へ移動する。
  // D-124：本人のまとめ表示（API-65）も同時に読み、1件以上あるときだけ一覧の上に出す。
  // D-128：右上のアカウント設定の入口に出す写真（API-70）も同時に読む
  // D-170・D-171：一覧とまとめ表示は本人が選んだ並び順で届き、その並び順も meta で一緒に届く
  const [{ data: lists, meta }, combinedViews, { avatar }] = await Promise.all([
    readAsUser<PackingListIndex>("/lists", "/lists", { includeMeta: true }),
    readAsUser<CombinedViewIndex>("/combined-views", "/lists", {
      includeMeta: true,
    }),
    readAsUser<MyAvatar>("/me/avatar", "/lists"),
  ]);
  const searchParams = await props.searchParams;
  // D-119：参加しているリストも並ぶが、100件の上限（D-50）は自分のリストだけで数える
  const ownCount = lists.filter((list) => list.is_owner).length;
  const isFull = ownCount >= MAX_LISTS;

  return (
    <main className="flex flex-col gap-6 py-8">
      {/* SC-05-2・D-128：件数は出さず、右上に写真（なければ人型）を置いて、アカウント設定（SC-12）への入口にする */}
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

      {/* 02_画面配置 SC-04-6：確認メールのリンクで認証が済んだ後 */}
      {searchParams.verified === "1" && (
        <p role="status">メール認証が完了しました。</p>
      )}

      {/* SC-05-4〜7：カードの「…」・左スワイプでの編集・複製・削除（D-120）。
          共同編集で参加しているリストも一緒に並べ、「…」から抜けられる（D-119） */}
      {/* D-148：描くたびに作る印。手元に残した画面を使い回したときに、裏で一覧を読み直す */}
      <OwnListIndex
        lists={lists}
        listSort={meta.list_sort}
        combinedViews={combinedViews.data}
        combinedViewSort={combinedViews.meta.combined_view_sort}
        renderId={crypto.randomUUID()}
      >
        {/* SC-05-3（D-73）：利用者の指示で、リストの一覧の下に置く。100件のときは押せない */}
        {isFull ? (
          <div className="flex flex-col gap-1">
            <button type="button" disabled className="self-start btn-primary">
              <span aria-hidden="true" className="mr-1.5">
                ＋
              </span>
              新しいリスト
            </button>
            <p>リストは100件までです。</p>
          </div>
        ) : (
          <AppLink
            href="/lists/new"
            prefetch={false}
            className="self-start btn-primary"
          >
            <span aria-hidden="true" className="mr-1.5">
              ＋
            </span>
            新しいリスト
          </AppLink>
        )}

        {/* SC-05-3（利用者が案から選んだ、D-73）：文字だけのリンクではなく、何ができるかが分かる案内のカードにする。
            自分のリストと見分けられるよう、地球の印（公開と同じ）と右向きの矢印を添え、カード全体を押せるようにする */}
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
      </OwnListIndex>
    </main>
  );
}
