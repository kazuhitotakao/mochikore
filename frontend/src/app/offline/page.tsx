import type { Metadata } from "next";
import { OfflineScreen } from "@/features/offline/OfflineScreen";

export const metadata: Metadata = { robots: { index: false } };

// どのページにも一緒に入る not-found.tsx が Cookie を読むので、書かないと開くたびに描くページになる
export const dynamic = "force-static";

// D-304：通信できないときに Service Worker（public/sw.js）が、開こうとした URL のまま返す画面の枠。
// ビルドのときに1回だけ作る静的なページで、本人のデータは入れない
export default function OfflinePage() {
  return <OfflineScreen />;
}
