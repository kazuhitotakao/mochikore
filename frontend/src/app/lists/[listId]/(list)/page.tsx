import { notFound } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { readAsUser } from "@/features/auth/requireUser";
import {
  combinedViewIdOf,
  combinedViewPath,
} from "@/features/combined-views/returnPath";
import { ListCreatedNotice } from "@/features/lists/ListCreatedNotice";
import { serverApi } from "@/lib/api/server";
import { realtimeConfig } from "@/lib/realtime/config";
import { ListDetail } from "@/features/lists/ListDetail";
import { isShowChecked, shownGroupIdsFrom } from "@/features/lists/showChecked";
import type { Category, PackingListDetail } from "@/types/api";

// SC-07 自分のリストの内容（通常画面）
export default async function ListPage(props: PageProps<"/lists/[listId]">) {
  const { listId } = await props.params;

  // URLの値をそのまま Laravel のパスへ入れないよう、正の整数だけを通す
  if (!/^[1-9][0-9]*$/.test(listId)) notFound();

  // D-43：他人のリストと存在しないリストは、どちらも「ページが見つかりません」
  // SC-07-17・D-73：独立しているカテゴリーの取得を同時に始め、画面を開くまでの待ち時間を減らす。
  const [listRead, categoryRead] = await Promise.allSettled([
    readAsUser<PackingListDetail>(`/lists/${listId}`, `/lists/${listId}`),
    serverApi<Category[]>("/categories"),
  ]);
  // D-43：同時に失敗しても、本人確認とリストのエラーを先に扱う。
  if (listRead.status === "rejected") throw listRead.reason;
  if (categoryRead.status === "rejected") throw categoryRead.reason;
  const list = listRead.value;
  const categories = categoryRead.value;
  const searchParams = await props.searchParams;
  // SC-11-6・SC-18-5 のコピーの後に開いたときだけ通知を出す
  const created = searchParams.copied === "1" ? "copied" : null;
  // D-124：まとめ表示（SC-20）のリスト名から開いたときは、「←」でまとめ表示へ戻る
  const combinedViewId = combinedViewIdOf(searchParams);
  // D-148：描くたびに作る印。手元に残した画面を使い回したときに、ListDetail が最後に見ていた状態で始めて裏で読み直す
  const renderId = crypto.randomUUID();

  return (
    // D-134：画面の下まで広げ、一覧の下の空き（押すと持ち物を追加）を画面の下まで届かせる
    <main className="flex flex-1 flex-col py-8">
      {/* 読み直した内容（操作が404になったとき・D-146 の戻った後・D-148 の使い回した後など）は、作り直さずに
          ListDetail が取り込む（入力中の文字や保存中のチェックを消さないため、D-59・D-148） */}
      <ListDetail
        key={list.id}
        list={list}
        renderId={renderId}
        categories={categories}
        initialShowChecked={isShowChecked(searchParams.show_checked)}
        // D-232：見出しの「チェック済みを表示」で出していた繰り返し利用のグループ（SC-06・SC-09 から戻ったときだけ）
        initialShownGroupIds={shownGroupIdsFrom(searchParams.shown_groups)}
        // SC-07-4・D-73：「…」を「←」と同じ行に置くので、「←」と通知も ListDetail の中に並べる
        backLink={
          <BackLink
            href={
              combinedViewId === null
                ? "/lists"
                : combinedViewPath(combinedViewId)
            }
          />
        }
        combinedViewId={combinedViewId}
        notice={created && <ListCreatedNotice key={list.id} kind={created} />}
        // F-35・D-119：共同編集のリストでは、ほかのメンバーの変更をすぐ出す。接続先は公開してよい値だけを渡す
        realtime={realtimeConfig()}
      />
    </main>
  );
}
