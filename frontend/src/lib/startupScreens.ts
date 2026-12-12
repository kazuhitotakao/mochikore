// D-220（利用者が案から選んだ）：iPhone でホーム画面から開いたとき、ページが出るまでの白い画面の代わりに出す起動画像。
// iPhone は画面の大きさがぴったり合う画像しか使わないので、機種の画面（縦向きの CSS の幅・高さと倍率）ごとに作る。
// 画像は app/apple-startup/[device]/route.tsx がビルドのときに作り、app/layout.tsx の metadata で <head> に並べる。
// 新しい大きさの iPhone が出たら、ここに足す（合う画像がない機種は、今までどおり白い画面になるだけ）

export type StartupScreen = {
  /** 画像の URL に使う名前 */
  id: string;
  width: number;
  height: number;
  ratio: 2 | 3;
};

const SIZES: readonly Omit<StartupScreen, "id">[] = [
  { width: 320, height: 568, ratio: 2 }, // SE（第1世代）
  { width: 375, height: 667, ratio: 2 }, // SE（第2・3世代）、8
  { width: 414, height: 736, ratio: 3 }, // 8 Plus
  { width: 375, height: 812, ratio: 3 }, // X・XS・11 Pro・12 mini・13 mini
  { width: 414, height: 896, ratio: 2 }, // XR・11
  { width: 414, height: 896, ratio: 3 }, // XS Max・11 Pro Max
  { width: 390, height: 844, ratio: 3 }, // 12・13・14・16e
  { width: 428, height: 926, ratio: 3 }, // 12 Pro Max・13 Pro Max・14 Plus
  { width: 393, height: 852, ratio: 3 }, // 14 Pro・15・15 Pro・16
  { width: 430, height: 932, ratio: 3 }, // 14 Pro Max・15 Plus・15 Pro Max・16 Plus
  { width: 402, height: 874, ratio: 3 }, // 16 Pro・17・17 Pro
  { width: 420, height: 912, ratio: 3 }, // Air
  { width: 440, height: 956, ratio: 3 }, // 16 Pro Max・17 Pro Max
];

export const STARTUP_SCREENS: readonly StartupScreen[] = SIZES.map(
  (screen) => ({
    ...screen,
    id: `${screen.width}x${screen.height}-${screen.ratio}x`,
  }),
);

/** <link rel="apple-touch-startup-image"> の media。縦向きのときだけ使う */
export function startupScreenMedia({ width, height, ratio }: StartupScreen) {
  return `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`;
}
