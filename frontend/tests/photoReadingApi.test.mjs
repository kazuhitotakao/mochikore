import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import "./resolveSource.mjs";

const { ALLOWED_ROUTES, findAllowedRoute } =
  await import("../src/lib/api/routes.ts");
const { clientApi, mutationSnapshot } =
  await import("../src/lib/api/client.ts");
const { ApiError, NETWORK_ERROR_MESSAGE } =
  await import("../src/lib/api/errors.ts");

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
// 打ち切られるまで返事をしない通信。打ち切られたかも調べられる
function neverAnswer() {
  const call = { aborted: false };
  globalThis.fetch = (url, { signal }) =>
    new Promise((resolve, reject) => {
      const stop = () => {
        call.aborted = true;
        reject(signal.reason);
      };
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop);
    });
  return call;
}
const isConnectionFailure = (failure) =>
  failure instanceof ApiError &&
  failure.status === 0 &&
  failure.message === NETWORK_ERROR_MESSAGE;

test("窓口は、写真の読み取り（API-99）と、読み取った項目の登録（API-100・101）を通す", () => {
  assert.ok(findAllowedRoute("POST", "/ai/list-photos"));
  assert.ok(findAllowedRoute("POST", "/lists/with-items"));
  assert.ok(findAllowedRoute("POST", "/lists/12/items/from-photo"));
  assert.equal(
    findAllowedRoute("POST", "/lists/mine/items/from-photo"),
    undefined,
  );
  assert.equal(findAllowedRoute("GET", "/ai/list-photos"), undefined);
  assert.equal(findAllowedRoute("POST", "/ai/list-photos/1"), undefined);
  assert.equal(findAllowedRoute("POST", "/ai/other"), undefined);
});

test("長く待つのは写真の読み取りだけで、公開先が打ち切る前に窓口が返事を返す", () => {
  const slow = ALLOWED_ROUTES.filter((route) => route.timeoutMs !== undefined);
  assert.deepEqual(slow, [findAllowedRoute("POST", "/ai/list-photos")]);
  const window = readFileSync(
    new URL("../src/app/api/[...path]/route.ts", import.meta.url),
    "utf8",
  );
  const maxSeconds = Number(window.match(/maxDuration = (\d+);/)?.[1]);
  assert.ok(slow[0].timeoutMs < maxSeconds * 1000);
});

test("「やめる」の合図で通信を打ち切り、つながらなかったときと同じ形で返す（SC-22-3）", async () => {
  const call = neverAnswer();
  const controller = new AbortController();
  const reading = clientApi("/ai/list-photos", {
    method: "POST",
    body: { photo: "" },
    mutates: false,
    timeoutMs: 60_000,
    signal: controller.signal,
  });
  // データを変えない通信なので、ほかの画面の読み直しを待たせない
  assert.equal(mutationSnapshot().pending, 0);
  controller.abort();
  await assert.rejects(reading, isConnectionFailure);
  assert.equal(call.aborted, true);

  // 送る前にやめていたら、送らずに同じ形で返す
  await assert.rejects(
    clientApi("/ai/list-photos", { signal: controller.signal }),
    isConnectionFailure,
  );
});

test("合図を渡しても、待つ時間が過ぎたら打ち切る", async () => {
  const call = neverAnswer();
  await assert.rejects(
    clientApi("/ai/list-photos", {
      method: "POST",
      mutates: false,
      timeoutMs: 20,
      signal: new AbortController().signal,
    }),
    isConnectionFailure,
  );
  assert.equal(call.aborted, true);
});
