import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import "./resolveSource.mjs";
import { FakeCaches, ORIGIN } from "./fakeCaches.mjs";

mock.timers.enable({
  apis: ["setTimeout", "Date"],
  now: new Date("2026-12-30T10:00:00Z"),
});
const { CONTENTS_CACHE, CONTENTS_PATH } =
  await import("../src/lib/offlineContents.ts");
const CODE = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const SHELL_CACHE = "mochikore-shell";
const SHELL = `<script src="/_next/static/a.js"></script><link href="/_next/static/a.css">`;

const settle = () => new Promise((resolve) => setImmediate(resolve));
const never = () => new Promise(() => {});

// Service Worker を1つ立てる。network は、サーバーの代わり（パス → 応答）
async function startWorker({ shell = SHELL, stored = ["list-1", "index"] }) {
  const caches = new FakeCaches();
  const listeners = {};
  const worker = {
    caches,
    asked: [],
    network: async (path) =>
      new Response(path === "/offline" ? shell : `サーバーの ${path}`),
  };
  const fetch = (request) => {
    const url = new URL(
      typeof request === "string" ? request : request.url,
      ORIGIN,
    );
    worker.asked.push(url.pathname);
    return worker.network(url.pathname);
  };
  caches.fetch = fetch;
  const contents = await caches.open(CONTENTS_CACHE);
  for (const key of stored) {
    await contents.put(CONTENTS_PATH + key, new Response("{}"));
  }
  const self = {
    addEventListener: (type, listener) => (listeners[type] = listener),
    location: { origin: ORIGIN },
    registration: {},
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  new Function("self", "caches", "fetch", CODE)(self, caches, fetch);

  const waits = [];
  worker.install = async () => {
    listeners.install({ waitUntil: (work) => waits.push(work) });
    await Promise.all(waits);
  };
  /** 応答。Service Worker が手を出さなければ "手を出さない"、失敗なら "失敗" */
  worker.request = (
    path,
    { mode = "navigate", headers = {}, ...init } = {},
  ) => {
    let answer = null;
    const url = new URL(path, ORIGIN);
    listeners.fetch({
      request: {
        url: url.href,
        method: "GET",
        mode,
        headers: new Headers(headers),
        ...init,
      },
      preloadResponse: Promise.resolve(undefined),
      respondWith: (response) => (answer = response),
      waitUntil: () => {},
    });
    if (!answer) return Promise.resolve("手を出さない");
    return answer.then(
      (response) => (response.type === "error" ? "失敗" : response.text()),
      () => "失敗",
    );
  };
  await worker.install();
  worker.asked.length = 0;
  return worker;
}
const down = async () => {
  throw new TypeError("Failed to fetch");
};
// 答えが出ているか（まだなら null）
async function peek(answer) {
  let result = null;
  void answer.then((text) => (result = text));
  await settle();
  await settle();
  return result;
}
const rsc = (headers = {}) => ({
  mode: "cors",
  headers: { RSC: "1", ...headers },
});

test("通信できるときは、いつもサーバーの画面を返す（D-304）", async () => {
  const worker = await startWorker({});
  assert.equal(await worker.request("/lists/1"), "サーバーの /lists/1");
  assert.equal(await worker.request("/account"), "サーバーの /account");
});

test("通信できないときは、どの画面でも枠を返す（D-304）", async () => {
  const worker = await startWorker({});
  worker.network = down;
  for (const path of ["/lists", "/lists/1", "/lists/2", "/account"]) {
    assert.equal(await worker.request(path), SHELL, path);
  }
  // 枠が使うファイルも、覚えたものを返す
  assert.equal(
    await worker.request("/_next/static/a.js", { mode: "no-cors" }),
    "サーバーの /_next/static/a.js",
  );
});

test("返事が来ないとき、覚えた画面は5秒で枠を返し、続けて開くときは待たない（D-304）", async () => {
  const worker = await startWorker({});
  worker.network = never;
  const first = worker.request("/lists/1");
  await settle();
  mock.timers.tick(4900);
  assert.equal(await peek(first), null);
  mock.timers.tick(100);
  assert.equal(await peek(first), SHELL);

  const second = worker.request("/lists");
  await settle();
  mock.timers.tick(500);
  assert.equal(await peek(second), SHELL);

  // 覚えていない画面は、出せるものがないので待ち続ける
  const unknown = worker.request("/lists/2");
  await settle();
  mock.timers.tick(20_000);
  assert.equal(await peek(unknown), null);
});

test("アプリの中で移るときも、届かなければ失敗にして開き直させる。先読み・読み直し・APIには手を出さない（D-304）", async () => {
  const worker = await startWorker({});
  worker.network = never;
  const moving = worker.request("/lists/1?_rsc=x", rsc());
  await settle();
  mock.timers.tick(5000);
  assert.equal(await peek(moving), "失敗");

  for (const [path, init] of [
    ["/lists/1?_rsc=x", rsc({ "Next-Router-Prefetch": "1" })],
    ["/lists/1?_rsc=x", rsc({ "Next-Router-Segment-Prefetch": "/_tree" })],
    ["/lists/1?_rsc=x", rsc({ "Next-Router-State-Tree": "%22refetch%22" })],
    ["/account?_rsc=x", rsc()],
    ["/api/lists/1", { mode: "cors" }],
    ["/lists/1", { mode: "navigate", method: "POST" }],
    ["https://example.com/lists/1", { mode: "navigate" }],
  ]) {
    assert.equal(await worker.request(path, init), "手を出さない", path);
  }
});

test("新しい版が公開されたら、使うファイルをそろえてから枠を替え、使わなくなった分を捨てる（D-304）", async () => {
  const worker = await startWorker({});
  const paths = () => worker.caches.paths(SHELL_CACHE);
  await worker.request("/_next/static/media/a.woff2", { mode: "cors" });
  await settle();
  assert.deepEqual((await paths()).sort(), [
    "/_next/static/a.css",
    "/_next/static/a.js",
    "/_next/static/media/a.woff2",
    "/offline",
  ]);

  const NEXT = SHELL.replaceAll("/a.", "/b.");
  const shellNow = async () =>
    (await (await worker.caches.open(SHELL_CACHE)).match("/offline")).text();
  const openAfter = async (network) => {
    worker.network = network;
    mock.timers.tick(11 * 60 * 1000);
    await worker.request("/lists/1");
    for (let turn = 0; turn < 5; turn++) await settle();
  };

  // ファイルが1つでも読めない・枠ではないものが返ったら、前の枠のまま
  await openAfter(async (path) =>
    path === "/_next/static/b.css"
      ? new Response("", { status: 404 })
      : new Response(path === "/offline" ? NEXT : "新しい"),
  );
  assert.equal(await shellNow(), SHELL);
  await openAfter(async () => new Response("<p>枠ではない</p>"));
  assert.equal(await shellNow(), SHELL);

  await openAfter(
    async (path) => new Response(path === "/offline" ? NEXT : "新しい"),
  );
  assert.equal(await shellNow(), NEXT);
  assert.deepEqual((await paths()).sort(), [
    "/_next/static/b.css",
    "/_next/static/b.js",
    "/_next/static/media/a.woff2",
    "/offline",
  ]);
});
