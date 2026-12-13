import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { optionalUser } from "@/features/auth/optionalUser";
import { PublicListScreen } from "@/features/lists/PublicListScreen";
import { publicListBackHref } from "@/features/lists/publicSearch";
import { ApiError } from "@/lib/api/errors";
import { serverApi } from "@/lib/api/server";
import type { PublicPackingListDetail } from "@/types/api";

export default async function PublicListPage(
  props: PageProps<"/public/lists/[listId]">,
) {
  const { listId } = await props.params;
  if (!/^[1-9][0-9]*$/.test(listId)) notFound();
  const params = await props.searchParams;
  const backHref = publicListBackHref(params.from);
  const [list, user] = await Promise.all([
    readPublicList(listId),
    optionalUser(),
  ]);

  return (
    <PublicListScreen
      // D-148：手元に残した画面を使い回して出したときは、裏で中身だけを読み直す（API-16）
      renderId={crypto.randomUUID()}
      readPath={`/public/lists/${list.id}`}
      list={list}
      copyPath={`/public/lists/${list.id}/copy`}
      importPath={`/public/lists/${list.id}/items/import`}
      loggedIn={user !== null}
      emailVerified={Boolean(user?.email_verified_at)}
      before={<BackLink href={backHref} />}
      // D-230：公開した本人が「…」から削除したら、「←」と同じ開いた元の画面へ戻る
      backHref={backHref}
      menu="public"
    />
  );
}

async function readPublicList(id: string): Promise<PublicPackingListDetail> {
  try {
    return await serverApi<PublicPackingListDetail>(`/public/lists/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.code === "not_found") notFound();
    throw error;
  }
}
