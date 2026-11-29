import { notFound } from "next/navigation";
import { RefreshWhenReused } from "@/components/RefreshWhenReused";
import { readAsUser } from "@/features/auth/requireUser";
import { combinedViewIdOf } from "@/features/combined-views/returnPath";
import { GroupingEditor } from "@/features/grouping/GroupingEditor";
import { realtimeConfig } from "@/lib/realtime/config";
import type { GroupingState } from "@/types/api";

// SC-09 グループ整理（任意）。自分のリストの内容（SC-07）の「グループを整理」を押したときだけ開く（D-56）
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
      {/* D-148：手元に残した画面を使い回して出したときは、裏で読み直す */}
      <RefreshWhenReused renderId={crypto.randomUUID()} />
      <GroupingEditor
        // D-148：使い回した画面の後に読み直して分類が変わっていたら、新しい内容で下書きを作り直す
        key={state.grouping_revision}
        listId={Number(listId)}
        initialState={state}
        includeChecked={includeChecked}
        // F-35・D-119：共同編集のリストでは、ほかのメンバーの変更を下書きへ取り込む
        realtime={realtimeConfig()}
        // D-124：まとめ表示から開いた SC-07 から来たときは、戻った SC-07 の「←」でまとめ表示へ戻す
        combinedViewId={combinedViewIdOf(searchParams)}
      />
    </main>
  );
}
