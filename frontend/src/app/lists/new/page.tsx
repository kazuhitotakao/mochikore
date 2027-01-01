import { redirect } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { PAGE_HEADING_ID, PageTopRow } from "@/components/PageTopRow";
import { requireUser } from "@/features/auth/requireUser";
import { ListForm } from "@/features/lists/ListForm";
import { serverApi } from "@/lib/api/server";
import type { Category } from "@/types/api";

// SC-06 リスト作成・編集（新規）
export default async function NewListPage() {
  // 本人の確認（API-04）を待ってからカテゴリーを読むと、Laravel への往復が2回分かかるので、同時に始める。
  // API-18 はログイン不要。画面を開いた分の期限の延長は API-04 で済んでいる
  const [userRead, categoryRead] = await Promise.allSettled([
    requireUser("/lists/new"),
    serverApi<Category[]>("/categories"),
  ]);
  // 同時に失敗しても、本人確認（ログイン画面へ移るなど）を先に扱う（SC-07 と同じ）
  if (userRead.status === "rejected") throw userRead.reason;
  const user = userRead.value;

  // D-19：メール認証が済むまで自分のリストは使えない
  if (!user.email_verified_at) redirect("/verify-email");

  if (categoryRead.status === "rejected") throw categoryRead.reason;
  const categories = categoryRead.value;

  return (
    <main className="flex flex-col gap-6 py-8">
      <PageTopRow back={<BackLink href="/lists" />} title="新しいリスト" />
      <h1 id={PAGE_HEADING_ID} className="text-2xl font-medium">
        新しいリスト
      </h1>
      <ListForm
        categories={categories}
        canReadPhoto={user.can_use_ai === true}
        isFakeAi={user.is_fake_ai === true}
      />
    </main>
  );
}
