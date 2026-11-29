import { CombinedLoading } from "@/features/combined-views/CombinedLoading";

// D-148：まとめ表示（SC-20）の骨組み。これがあるので、一覧のカードは骨組みだけを先読みできる
// （ページの読み込み＝ Laravel への送信とログインの期限の延長は、押してから行う。D-36）
export default function Loading() {
  return <CombinedLoading />;
}
