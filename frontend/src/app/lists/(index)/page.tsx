import { readAsUser } from "@/features/auth/requireUser";
import { OwnListsScreen } from "@/features/lists/OwnListsScreen";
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
    <OwnListsScreen
      avatar={avatar}
      lists={lists}
      listSort={meta.list_sort}
      combinedViews={combinedViews.data}
      combinedViewSort={combinedViews.meta.combined_view_sort}
      publicListsSummary={meta.public_lists_summary}
      // D-148：描くたびに作る印。手元に残した画面を使い回したときに、裏で一覧を読み直す
      renderId={crypto.randomUUID()}
      // D-121・D-256：メール認証を済ませて移ってきたときの「メール認証が完了しました。」は画面下に出す
      emailVerified={searchParams.verified === "1"}
    />
  );
}
