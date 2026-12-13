import { notFound } from "next/navigation";
import { readAsUser } from "@/features/auth/requireUser";
import { combinedViewIdOf } from "@/features/combined-views/returnPath";
import { GroupingScreen } from "@/features/grouping/GroupingScreen";
import { shownGroupIdsFrom } from "@/features/lists/showChecked";
import { realtimeConfig } from "@/lib/realtime/config";
import type { GroupingState } from "@/types/api";

// SC-09 グループ整理（任意）。自分のリストの内容（SC-07）の「←」の行の「項目を整理」（「…」の左のアイコン）を押したときだけ開く（D-56・D-184）
export default async function GroupingPage(
  props: PageProps<"/lists/[listId]/grouping">,
) {
  const { listId } = await props.params;
  const searchParams = await props.searchParams;

  // URLの値をそのまま Laravel のパスへ入れないよう、正の整数だけを通す
  if (!/^[1-9][0-9]*$/.test(listId)) notFound();

  // D-95：SC-07 と同じ表示で始める（表示中に開いたらチェック済みも出す）。画面の中でも切り替えられる
  const includeChecked = searchParams.show_checked === "1";

  // SC-09-1：最新の分類を読む（API-29）。読めなければ編集を始めない（エラーの画面になる）。
  // D-43：他人のリストと存在しないリストは、どちらも「ページが見つかりません」
  const state = await readAsUser<GroupingState>(
    `/lists/${listId}/grouping`,
    `/lists/${listId}/grouping`,
  );

  return (
    <main className="flex flex-col py-8">
      <GroupingScreen
        // D-148：手元に残した画面を使い回して出したときは、裏で分類だけを読み直す
        renderId={crypto.randomUUID()}
        listId={Number(listId)}
        initialState={state}
        includeChecked={includeChecked}
        // D-232：SC-07 の見出しごとのチェック済みの表示。ここでは使わず、戻った SC-07 へそのまま渡す
        shownGroupIds={shownGroupIdsFrom(searchParams.shown_groups)}
        // F-35・D-119：共同編集のリストでは、ほかのメンバーの変更を下書きへ取り込む
        realtime={realtimeConfig()}
        // D-124：まとめ表示から開いた SC-07 から来たときは、戻った SC-07 の「←」でまとめ表示へ戻す
        combinedViewId={combinedViewIdOf(searchParams)}
      />
    </main>
  );
}
