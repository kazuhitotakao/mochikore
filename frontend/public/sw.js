// D-304（利用者の指示）：通信できないときに、前に開いたリストを開けるようにする Service Worker。
// ここでは画面の枠（/offline）を返すだけで、中身は枠の中の OfflineScreen が、端末に覚えた内容（src/lib/offlineContents.ts）から描く。
// 通信できるときは、いつもサーバーの画面を返す（古い画面を出さない）。API（/api/）と先読みには手を出さない。
// ビルドを通らないファイルなので、どのブラウザでも動く書き方だけを使い、import はしない。
// やめるときは、このファイルを「登録を外してキャッシュを消す」だけの内容に替えて公開する（消すだけでは端末に残る）

// 画面の枠と、枠が使う JavaScript・CSS・書体
const SHELL_CACHE = "mochikore-shell";
const SHELL_PATH = "/offline";
// 端末に覚えたリストの中身。src/lib/offlineContents.ts と同じ値にする
const CONTENTS_CACHE = "mochikore-contents";
const CONTENTS_PATH = "/offline-contents/";

// 覚えている画面で、この時間たっても届かなければ、覚えた内容を先に出す（電波が弱いとき）
const SLOW_MS = 5000;
// 直前に届かなかったときは、もう一度長く待たない
const SLOW_AGAIN_MS = 500;
const RECENTLY_SLOW_MS = 30000;
// 枠が新しくなっていないかを確かめる間隔
const SHELL_CHECK_MS = 10 * 60 * 1000;

let shellCheckedAt = 0;
let lastSlowAt = 0;

self.addEventListener("install", (event) => {
  event.waitUntil(updateShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // 開くたびに Service Worker の起動を待たせないよう、起動と同時にページを読み始める
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(openPage(event, url));
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(readAsset(request, url));
  } else if (isScreenRead(request) && contentsKey(url.pathname)) {
    event.respondWith(readScreen(request, url));
  }
});

// 覚えている画面のパス → 覚えた場所の名前。ほかの画面は null
function contentsKey(pathname) {
  if (pathname === "/lists") return "index";
  const match = /^\/(lists|combined)\/([1-9][0-9]*)$/.exec(pathname);
  if (!match) return null;
  return (match[1] === "lists" ? "list-" : "combined-") + match[2];
}

async function isStored(pathname) {
  const key = contentsKey(pathname);
  if (!key) return false;
  const stored = await caches.match(CONTENTS_PATH + key, {
    cacheName: CONTENTS_CACHE,
  });
  return stored !== undefined;
}

// アプリの中で画面を移るときの読み込み（Next.js）。先読みと、今の画面の読み直し（refetch）は除く
function isScreenRead(request) {
  return (
    request.headers.get("RSC") === "1" &&
    !request.headers.has("Next-Router-Prefetch") &&
    !request.headers.has("Next-Router-Segment-Prefetch") &&
    !(request.headers.get("Next-Router-State-Tree") || "").includes("refetch")
  );
}

// 時間内に届けばその応答、届かなければ null。通信の失敗はそのまま投げる
function within(network, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      lastSlowAt = Date.now();
      resolve(null);
    }, ms);
    network.then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function waitTime() {
  return Date.now() - lastSlowAt < RECENTLY_SLOW_MS ? SLOW_AGAIN_MS : SLOW_MS;
}

// ページを開く・読み込み直す
async function openPage(event, url) {
  const network = (async () =>
    (await event.preloadResponse) || fetch(event.request))();
  event.waitUntil(
    network.then(
      () => updateShell().catch(() => undefined),
      () => undefined,
    ),
  );
  try {
    if (!(await isStored(url.pathname))) return await network;
    const response = await within(network, waitTime());
    if (response) return response;
  } catch (error) {
    const shell = await readShell();
    if (shell) return shell;
    throw error;
  }
  // 遅いだけで、枠もまだなければ、届くまで待つ
  return (await readShell()) || network;
}

function readShell() {
  return caches.match(SHELL_PATH, { cacheName: SHELL_CACHE });
}

// アプリの中で覚えている画面へ移る。届かなければ失敗にすると、Next.js がページごと開き直すので、openPage が枠を返す
async function readScreen(request, url) {
  const network = fetch(request);
  if (!(await isStored(url.pathname))) return network;
  return (await within(network, waitTime())) || Response.error();
}

// JavaScript・CSS・書体。名前に中身の印が付いていて変わらないので、覚えていればそれを使う
async function readAsset(request, url) {
  const stored = await caches.match(request, { cacheName: SHELL_CACHE });
  if (stored) return stored;
  const response = await fetch(request);
  // 日本語の書体は細かく分かれていて、枠からは使う分が分からない。画面で使った分だけを覚える
  if (response.ok && url.pathname.endsWith(".woff2")) {
    const copy = response.clone();
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.put(request, copy))
      .catch(() => undefined);
  }
  return response;
}

// 枠を新しくする。使うファイルを全部そろえてから枠を替え、途中で失敗したら前の枠を使い続ける
async function updateShell() {
  if (Date.now() - shellCheckedAt < SHELL_CHECK_MS) return;
  shellCheckedAt = Date.now();
  const response = await fetch(SHELL_PATH, {
    cache: "no-cache",
    credentials: "omit",
  });
  if (!response.ok || response.redirected) return;
  const cache = await caches.open(SHELL_CACHE);
  const html = await response.clone().text();
  const current = await cache.match(SHELL_PATH);
  if (current && (await current.text()) === html) return;

  const assets = new Set(
    html.match(/\/_next\/static\/[\w./~%()[\]-]+\.(?:js|css)(?:\?[\w=&-]+)?/g),
  );
  // 画面の部品を1つも読まない応答は枠ではない（途中で切れた・別のものが返った）。前の枠を使い続ける
  if (assets.size === 0) return;
  await Promise.all(
    [...assets].map(async (path) => {
      if (!(await cache.match(path))) await cache.add(path);
    }),
  );
  await cache.put(SHELL_PATH, response);
  for (const request of await cache.keys()) {
    const { pathname, search } = new URL(request.url);
    if (pathname === SHELL_PATH || pathname.endsWith(".woff2")) continue;
    if (!assets.has(pathname + search)) await cache.delete(request);
  }
}
