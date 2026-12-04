import { ListIndexLoading } from "@/features/lists/ListIndexLoading";

// D-174：自分のリスト一覧（SC-05）の骨組み。アプリを開いた直後（start_url は /lists、D-147）に、
// Laravel から一覧が届くまで白い画面が続かないよう、先に見出しを出す。
// ルートグループ（index）に置き、リストの作成・編集（SC-06）・グループ整理（SC-09）は包まない
export default function Loading() {
  return <ListIndexLoading />;
}
