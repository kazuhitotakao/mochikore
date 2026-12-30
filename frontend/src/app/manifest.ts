import type { MetadataRoute } from "next";

// D-115：スマホのホーム画面に追加したとき、ブラウザの枠を隠してアプリのように開く。
// 通信できないときに前に開いたリストを出す仕組み（D-304）は、public/sw.js と features/offline/ にある
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "もちこれ",
    short_name: "もちこれ",
    description:
      "用途ごとに持ち物・買い物のリストを作り、チェックして使うアプリ",
    lang: "ja",
    // D-147：開き先を変えても、追加済みの端末で別のアプリにならないよう、見分けは前の開き先（/）のままにする
    id: "/",
    // D-147：トップ（SC-01）で本人を確かめてから移す1往復を省き、自分のリスト一覧（SC-05）から開く。
    // ログインしていなければ、一覧の画面が Laravel へ送らずにログイン（SC-02）へ移す（D-80）
    start_url: "/lists",
    scope: "/",
    display: "standalone",
    // 開くときの地と上の帯は、画面の地と同じ生成り（globals.css の background）
    background_color: "#fffdf8",
    theme_color: "#fffdf8",
    // app/icon.tsx が作る画像。絵は中心の円に収めてあるので、Android の丸い切り抜き（maskable）にも使う
    icons: [
      { src: "/icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon/512",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
