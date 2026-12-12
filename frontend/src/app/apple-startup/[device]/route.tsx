import { ImageResponse } from "next/og";
import { AppIconArt } from "@/app/appIconArt";
import { STARTUP_SCREENS } from "@/lib/startupScreens";

// D-220：iPhone でホーム画面から開いたときの起動画像（lib/startupScreens.ts）。画面の地と同じ生成りの真ん中に、
// ホーム画面のアイコン（D-115）と同じ絵を置く。ページが出ると画面に替わるので、文字や読み込み中の印は入れない。
// 機種ごとの画像はビルドのときに作って配り、一覧にない名前は 404 にする
const BACKGROUND = "#fffdf8";
// 真ん中のアイコンの大きさ（CSS の px）と角の丸み（iPhone のホーム画面のアイコンに近い割合）
const ICON_SIZE = 96;
const ICON_RADIUS = 0.225;

export const dynamicParams = false;

export function generateStaticParams() {
  return STARTUP_SCREENS.map(({ id }) => ({ device: id }));
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/apple-startup/[device]">,
) {
  const { device } = await params;
  const screen = STARTUP_SCREENS.find(({ id }) => id === device);
  if (!screen) return new Response(null, { status: 404 });

  const icon = ICON_SIZE * screen.ratio;
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        background: BACKGROUND,
      }}
    >
      <div
        style={{
          display: "flex",
          width: icon,
          height: icon,
          borderRadius: icon * ICON_RADIUS,
          overflow: "hidden",
        }}
      >
        <AppIconArt />
      </div>
    </div>,
    {
      width: screen.width * screen.ratio,
      height: screen.height * screen.ratio,
    },
  );
}
