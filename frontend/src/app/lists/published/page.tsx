import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { readAsUser } from "@/features/auth/requireUser";
import { MyPublishedLists } from "@/features/lists/MyPublishedLists";
import type { PaginatedResponse, PublishedListSummary } from "@/types/api";
import { notFound, redirect } from "next/navigation";

export default async function PublishedListsPage(
  props: PageProps<"/lists/published">,
) {
  const { page } = await props.searchParams;
  if (
    page !== undefined &&
    (typeof page !== "string" ||
      !/^[1-9][0-9]*$/.test(page) ||
      !Number.isSafeInteger(Number(page)))
  ) {
    notFound();
  }

  const query = page === undefined ? "" : `?page=${page}`;
  const result = await readAsUser<PaginatedResponse<PublishedListSummary>>(
    `/me/public-lists${query}`,
    `/lists/published${query}`,
    { includeMeta: true },
  );
  if (result.meta.current_page > result.meta.last_page) {
    redirect(
      result.meta.last_page > 1
        ? `/lists/published?page=${result.meta.last_page}`
        : "/lists/published",
    );
  }

  return (
    <main className="flex flex-col gap-5 py-8">
      <PageTopRow back={<BackLink href="/lists" />} title="自分の公開リスト" />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        自分の公開リスト
      </h1>
      <MyPublishedLists
        renderId={crypto.randomUUID()}
        page={result.meta.current_page}
        initial={{ lists: result.data, lastPage: result.meta.last_page }}
      />
    </main>
  );
}
