import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { readAsUser } from "@/features/auth/requireUser";
import { MyPublishedLists } from "@/features/lists/MyPublishedLists";
import type { PublishedListSummary } from "@/types/api";

// D-210：全部を1画面に出す。ページを分けていたころの ?page=n で開いても、同じ一覧を出す
export default async function PublishedListsPage() {
  const lists = await readAsUser<PublishedListSummary[]>(
    "/me/public-lists",
    "/lists/published",
  );

  return (
    <main className="flex flex-col gap-5 py-8">
      <PageTopRow back={<BackLink href="/lists" />} title="自分の公開リスト" />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        自分の公開リスト
      </h1>
      <MyPublishedLists renderId={crypto.randomUUID()} initial={{ lists }} />
    </main>
  );
}
