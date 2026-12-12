import type { Metadata, Viewport } from "next";
import { Noto_Sans_JP } from "next/font/google";
import { LastScreenSync } from "@/components/LastScreenSync";
import { PublicBarSync } from "@/components/PublicBarSync";
import { TextSizeSync } from "@/components/TextSizeSync";
import { LAST_SCREEN_SCRIPT } from "@/lib/lastScreen";
import { PUBLIC_BAR_SCRIPT } from "@/lib/publicBar";
import { STARTUP_SCREENS, startupScreenMedia } from "@/lib/startupScreens";
import {
  DEFAULT_TEXT_SIZE,
  TEXT_SIZE_ATTRIBUTES,
  TEXT_SIZE_SCRIPT,
} from "@/lib/textSize";
import "./globals.css";

// D-73：端末ごとに書体が変わらないよう、画面の絵と同じ Noto Sans JP にそろえる（利用者の指示）。
// ビルドのときに取り込んで自分のサイトから配るので、利用者のブラウザは Google へ通信しない。
// 日本語の文字は細かく分けたファイルを、その画面で使う分だけ読み込む。先読みするのは英数字だけ
const notoSansJp = Noto_Sans_JP({
  variable: "--font-noto-sans-jp",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "もちこれ",
  description: "用途ごとに持ち物・買い物のリストを作り、チェックして使うアプリ",
  // D-115：iPhone でホーム画面に追加したときの表示名と、ブラウザの枠を隠して開く設定
  appleWebApp: {
    capable: true,
    title: "もちこれ",
    statusBarStyle: "default",
    // D-220：開いてからページが出るまで、白い画面の代わりにアイコンを出す（機種ごとの画像）
    startupImage: STARTUP_SCREENS.map((screen) => ({
      url: `/apple-startup/${screen.id}`,
      media: startupScreenMedia(screen),
    })),
  },
};

// D-115：ホーム画面から開いたときの上の帯の色。画面の地（globals.css の background）と同じ生成り
export const viewport: Viewport = {
  themeColor: "#fffdf8",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // D-135・D-153：<head> の文が、描く前に <html> へ文字の大きさの印（data-text-size・data-combined-text-size）を
    // 付け直す。ここでは初めの値（中）を付けておく（文が動かないときも中で描く）。
    // サーバーで描いた内容と違ってよい属性なので、食い違いの警告を止める（Next.js の手引きのとおり）
    <html
      lang="ja"
      className={`${notoSansJp.variable} h-full antialiased`}
      {...{
        [TEXT_SIZE_ATTRIBUTES.list]: DEFAULT_TEXT_SIZE,
        [TEXT_SIZE_ATTRIBUTES.combined]: DEFAULT_TEXT_SIZE,
      }}
      suppressHydrationWarning
    >
      <head>
        {/* D-182：ホーム画面から開き直した直後は、ページを描く前に最後の画面へ移る */}
        <script dangerouslySetInnerHTML={{ __html: LAST_SCREEN_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_SCRIPT }} />
        {/* D-209：SC-05 の読み込み中から、公開リストの帯と「＋」を同じ位置に出す */}
        <script dangerouslySetInnerHTML={{ __html: PUBLIC_BAR_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <TextSizeSync />
        <LastScreenSync />
        <PublicBarSync />
        {/* D-73：スマホ幅を基準に1列で並べ、パソコンでは中央に最大640pxで表示する。
            パソコンでは左右に生成り色の地を見せ、画面の地（少し明るい色）と線で分ける。
            D-124：まとめ表示（SC-20、data-wide-page）だけは、幅1024px以上でリストを横に並べるため最大1280pxにする */}
        <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col bg-background px-5 sm:border-x sm:border-line lg:has-[[data-wide-page]]:max-w-7xl">
          {children}
        </div>
      </body>
    </html>
  );
}
