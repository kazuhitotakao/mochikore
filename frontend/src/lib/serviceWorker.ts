/**
 * D-304：通信できないときに画面の枠（/offline）を返す Service Worker（public/sw.js）を登録する。
 * 開発サーバーでは、書き換えた画面が古いまま出ないよう登録しない（確かめるときは npm run build と npm run start）
 */
export function registerServiceWorker(): void {
  if (process.env.NODE_ENV !== "production") return;
  if (!("serviceWorker" in navigator)) return;
  // 登録できなくても、通信できるときの画面はそのまま使える
  navigator.serviceWorker.register("/sw.js").catch(() => undefined);
}
