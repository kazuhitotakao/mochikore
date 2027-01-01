import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import "./resolveSource.mjs";
import { FakeCaches } from "./fakeCaches.mjs";

const NOW = new Date("2026-12-30T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });

const caches = new FakeCaches();
globalThis.window = {
  caches,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.document = { addEventListener() {}, visibilityState: "visible" };

const offline = await import("../src/lib/offlineContents.ts");
const { saveOfflineList, saveOfflineSentCheck } =
  await import("../src/features/lists/offlineLists.ts");
const unsent = await import("../src/features/lists/unsentChecks.ts");

const item = (id, fields = {}) => ({
  id,
  name: `牛乳${id}`,
  is_checked: false,
  last_checked_at: null,
  previous_checked_at: null,
  checked_by: null,
  ...fields,
});
const list = (id, fields = {}) => ({
  id,
  title: `リスト${id}`,
  share_token: "share-secret",
  invite_token: "invite-secret",
  invite_expires_at: "2027-01-02T00:00:00.000Z",
  items: [item(id * 10 + 1), item(id * 10 + 2)],
  groups: [{ id: id * 10 + 5, name: "冷蔵", is_checked: false }],
  ...fields,
});
const paths = () => caches.paths(offline.CONTENTS_CACHE);
const keys = async () =>
  (await paths()).map((path) => path.slice(offline.CONTENTS_PATH.length));
const read = async (key) => (await offline.readOffline(key))?.data ?? null;

beforeEach(async () => {
  await offline.clearOffline();
  mock.timers.setTime(NOW.getTime());
});

test("リストを覚えて読み戻せる。限定公開のリンクと招待リンク、写真の読み取りを使えるかは覚えない（D-304・D-309）", async () => {
  saveOfflineList(list(1, { can_use_ai: true, is_fake_ai: true }));
  const stored = await offline.readOffline("list-1");
  assert.equal(stored.data.title, "リスト1");
  assert.equal(stored.savedAt, NOW.getTime());
  assert.equal(stored.data.share_token, null);
  assert.equal(stored.data.invite_token, null);
  assert.equal(stored.data.invite_expires_at, null);
  assert.ok(!("can_use_ai" in stored.data));
  assert.ok(!("is_fake_ai" in stored.data));
  assert.equal(await read("list-2"), null);
});

test("続けて変わったときは、少し待って最後の内容だけを書く（D-304）", async () => {
  const cache = await caches.open(offline.CONTENTS_CACHE);
  const put = mock.method(cache, "put");
  for (const title of ["あ", "い", "う"]) saveOfflineList(list(1, { title }));
  assert.equal(put.mock.callCount(), 0);
  mock.timers.tick(300);
  assert.equal((await read("list-1")).title, "う");
  assert.equal(put.mock.callCount(), 1);
  // 同じ内容は書き直さない
  saveOfflineList(list(1, { title: "う" }));
  await read("list-1");
  assert.equal(put.mock.callCount(), 1);
});

test("リストは新しい30件まで。30日開いていないリストも捨てる（D-304）", async () => {
  saveOfflineList(list(900));
  await read("list-900");
  mock.timers.setTime(NOW.getTime() + 31 * DAY);
  saveOfflineList(list(1));
  await read("list-1");
  assert.deepEqual(await keys(), ["list-1"]);

  offline.saveOffline("common", { categories: [], realtime: null });
  for (let id = 2; id <= 35; id++) {
    mock.timers.tick(1000);
    saveOfflineList(list(id));
    await read(`list-${id}`);
  }
  const kept = await keys();
  assert.equal(kept.length, offline.MAX_OFFLINE_LISTS + 1);
  assert.ok(kept.includes("common"));
  assert.ok(!kept.includes("list-5"));
  assert.ok(kept.includes("list-6") && kept.includes("list-35"));
});

test("一覧にないリスト・まとめ表示は忘れる（削除された・外された。D-304）", async () => {
  for (const id of [1, 2]) saveOfflineList(list(id));
  offline.saveOffline("combined-7", { id: 7, name: "家", lists: [] });
  offline.saveOffline("combined-8", { id: 8, name: "旅", lists: [] });
  offline.saveOffline("index", { lists: [] });
  await read("index");
  offline.keepOfflineOnly([2], [8]);
  await read("index");
  assert.deepEqual((await keys()).sort(), ["combined-8", "index", "list-2"]);

  await offline.removeOffline("list-2");
  assert.equal(await read("list-2"), null);
  // 忘れた後に開き直したら、同じ内容でもまた覚える
  saveOfflineList(list(2));
  assert.equal((await read("list-2")).id, 2);
});

test("まだ送っていないチェックは、付ける前の内容で覚える（開き直したときに重ねる。D-303・D-304）", async () => {
  const before = item(11);
  unsent.holdUnsentCheck(1, {
    kind: "item",
    id: 11,
    wanted: true,
    wasChecked: false,
    shownCheckedAt: null,
    before,
  });
  saveOfflineList(
    list(1, {
      items: [
        item(11, {
          is_checked: true,
          last_checked_at: "2026-12-30T10:00:00.000Z",
        }),
        item(12),
      ],
    }),
  );
  const stored = await read("list-1");
  assert.equal(stored.items[0].is_checked, false);
  assert.equal(stored.items[0].last_checked_at, null);
});

test("リストの画面を開いていないうちに送れたチェックを、覚えた内容にも入れる（D-304）", async () => {
  saveOfflineList(list(2));
  const saved = item(21, {
    is_checked: true,
    last_checked_at: "2026-12-30T10:05:00.000Z",
    checked_by: { id: 1, display_name: "ママ", color: 0 },
  });
  saveOfflineSentCheck(2, { kind: "item", id: 21, wanted: true }, saved);
  saveOfflineSentCheck(2, { kind: "group", id: 25, wanted: true }, null);
  // 覚えていないリストには何もしない
  saveOfflineSentCheck(3, { kind: "item", id: 31, wanted: true }, item(31));
  const stored = await read("list-2");
  assert.equal(stored.items[0].is_checked, true);
  assert.equal(stored.items[0].last_checked_at, "2026-12-30T10:05:00.000Z");
  assert.equal(stored.items[0].checked_by.display_name, "ママ");
  assert.equal(stored.items[1].is_checked, false);
  assert.equal(stored.groups[0].is_checked, true);
  assert.deepEqual(await keys(), ["list-2"]);
});

test("画面のパスから、覚えた場所の名前を決める（D-304）", () => {
  assert.equal(offline.offlineKeyOf("/lists"), "index");
  assert.equal(offline.offlineKeyOf("/lists/12"), "list-12");
  assert.equal(offline.offlineKeyOf("/combined/3"), "combined-3");
  for (const path of ["/", "/lists/new", "/lists/12/edit", "/account"]) {
    assert.equal(offline.offlineKeyOf(path), null, path);
  }
});

// 覚えない印は戻せないので、最後に置く
test("ログイン・ログアウトの区切りで全部消し、移るまでの間も覚え直さない（D-304）", async () => {
  saveOfflineList(list(1));
  await read("list-1");
  saveOfflineList(list(2));
  await offline.forgetOffline();
  assert.deepEqual(await paths(), []);
  saveOfflineList(list(1));
  offline.flushOffline();
  assert.equal(await read("list-1"), null);
});
