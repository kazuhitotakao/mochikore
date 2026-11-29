import { ListLoading } from "@/features/lists/ListLoading";

// D-148：リストの内容（SC-07）の骨組み。これがあるので、一覧のカードは骨組みだけを先読みできる
// （ページの読み込み＝ Laravel への送信とログインの期限の延長は、押してから行う。D-36）
export default function Loading() {
  return <ListLoading />;
}
