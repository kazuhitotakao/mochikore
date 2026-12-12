import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { RESUME_COOKIE, resumePath } from "@/lib/lastScreen";

/**
 * D-220（利用者が案から選んだ）：ホーム画面から閉じて開き直したとき、開き先（/lists、D-147）を描かずに、
 * 最後の画面（D-182）へサーバーから移す。一覧を読み込んでから <head> の文で移すと、その分だけ白い画面が長いため。
 * 移す先は、画面が見えなくなったときに lib/lastScreenMemory.ts が書いた Cookie。どのページも読み込んだら消すので、
 * アプリの中で一覧を開いたときは移さない。
 * 骨組み（loading.tsx）より外のここで移すので、ページを返す前に 307 で移る（ページの中で移ると、骨組みを返した後に
 * ブラウザで移すことになり、速くならない）。
 */
export default async function ListIndexLayout({
  children,
}: LayoutProps<"/lists">) {
  const path = resumePath((await cookies()).get(RESUME_COOKIE)?.value);
  if (path) redirect(path);

  return children;
}
