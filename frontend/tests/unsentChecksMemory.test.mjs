import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./resolveSource.mjs";

mock.timers.enable({
  apis: ["setTimeout", "Date"],
  now: new Date("2026-12-30T10:00:00Z"),
});

// 端末のブラウザの代わり。storage の合図は、別のタブが書いたことにして送る
const stored = new Map();
const listeners = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  },
  addEventListener: (type, listener) => listeners.set(type, listener),
  removeEventListener: (type) => listeners.delete(type),
};
globalThis.document = { addEventListener() {}, visibilityState: "visible" };

const KEY = "mochikore:unsent-checks";
const HOUR = 60 * 60 * 1000;
const now = () => Date.now();
const entry = (list_id, id, fields = {}) => ({
  list_id,
  kind: "item",
  id,
  wanted: true,
  was_checked: false,
  shown_checked_at: "2026-12-30T09:00:00.000Z",
  pressed_at: now() - HOUR,
  ...fields,
});
const written = () => JSON.parse(stored.get(KEY) ?? "[]");
const writtenIds = () => written().map((check) => `${check.kind}-${check.id}`);

// 閉じる前に残っていたもの
stored.set(
  KEY,
  JSON.stringify([
    entry(1, 11),
    entry(1, 12, { wanted: false, was_checked: true }),
    entry(1, 13, { pressed_at: now() - 25 * HOUR }),
    entry(2, 21),
    entry(2, 5, { kind: "group", shown_checked_at: null }),
    { list_id: 3, id: "こわれた内容" },
  ]),
);

const checks = await import("../src/features/lists/unsentChecks.ts");
const memory = await import("../src/lib/unsentChecksMemory.ts");
const { waitForItemSaves } =
  await import("../src/features/lists/itemSaveQueue.ts");

const item = (id, fields = {}) => ({
  id,
  name: `牛乳${id}`,
  memo: "低脂肪",
  group_id: null,
  above_group_id: null,
  sort_order: id,
  is_checked: false,
  is_hidden: false,
  last_checked_at: null,
  previous_checked_at: null,
  checked_by: { id: 9, display_name: "ママ", color: 1 },
  ...fields,
});

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let respond = () => {
  throw new TypeError("offline");
};
const calls = [];
globalThis.fetch = async (url, init) => {
  const call = { url, body: JSON.parse(init.body) };
  calls.push(call);
  return respond(call);
};
const online = ({ url, body }) =>
  url.endsWith("/check")
    ? new Response(null, { status: 204 })
    : json(200, {
        data: item(Number(url.split("/")[3]), {
          is_checked: body.is_checked,
          last_checked_at: "2026-12-30T10:00:01.000000Z",
        }),
      });

const unseen = [];

test("開き直したら、端末に覚えたチェックを押した順に戻す。24時間を過ぎた分・読めない分は戻さず、送り始める", async () => {
  checks.startUnsentChecks((sent) =>
    unseen.push(sent.map(({ listId, check }) => [listId, check.id])),
  );
  assert.equal(checks.unsentCheckCount(1), 2);
  assert.equal(checks.unsentCheckCount(2), 2);
  assert.equal(checks.unsentCheckCount(3), 0);
  assert.equal(checks.unsentCheckOf(1, "item", 13), undefined);
  assert.equal(checks.unsentCheckOf(1, "item", 12).wanted, false);
  assert.equal(checks.unsentCheckOf(1, "item", 11).before, null);

  await waitForItemSaves(1);
  await waitForItemSaves(2);
  // 通信できないので、どちらのリストも最初の1件だけ試して残す
  assert.deepEqual(
    calls.map(({ url }) => url),
    ["/api/items/11", "/api/items/21"],
  );
  assert.deepEqual(writtenIds(), ["item-11", "item-12", "item-21", "group-5"]);
  assert.deepEqual(unseen, []);
});

test("2回目からは戻さない（送れて消した分が、また出てこない）", () => {
  const before = stored.get(KEY);
  stored.set(KEY, JSON.stringify([...written(), entry(7, 71)]));
  checks.restoreUnsentChecks();
  assert.equal(checks.unsentCheckCount(7), 0);
  stored.set(KEY, before);
});

test("戻したチェックを、読んだ内容に重ねて出す。ほかのメンバーが消した項目の分は、端末からも消す", () => {
  const contents = { items: [item(11)], groups: [] };
  checks.reconcileUnsentChecks(1, contents);
  assert.equal(checks.unsentCheckCount(1), 1);
  assert.deepEqual(writtenIds(), ["item-11", "item-21", "group-5"]);
  const [shown] = checks.withUnsentChecks(1, contents).items;
  assert.equal(shown.is_checked, true);
  assert.equal(shown.last_checked_at, "2026-12-30T09:00:00.000Z");
  assert.equal(shown.checked_by, null);
});

test("通信が戻ったら送り、端末から消す。画面が受け取れないうちに送れたら、読み直すよう知らせる", async () => {
  respond = online;
  const received = [];
  const stop = checks.watchUnsentResults(1, {
    onSent: (check) => received.push(check.id),
    onRefused: () => assert.fail("断られない"),
  });
  calls.length = 0;
  checks.flushUnsentChecks();
  await waitForItemSaves(1);
  await waitForItemSaves(2);
  assert.deepEqual(
    calls.map(({ url, body }) => [url, body.is_checked]),
    [
      ["/api/items/11", true],
      ["/api/items/21", true],
      ["/api/groups/5/check", true],
    ],
  );
  assert.equal(stored.has(KEY), false);
  // リスト1は開いている画面が受け取り、リスト2は受け取る画面がないので、送り終わったときにまとめて知らせる
  assert.deepEqual(received, [11]);
  assert.deepEqual(unseen, [
    [
      [2, 21],
      [2, 5],
    ],
  ]);
  stop();
});

test("押したばかりのチェックは送る前に覚え、返事が来たら消す。押し直した分・残した分は消さない", () => {
  const press = (id, wanted) => ({
    kind: "item",
    id,
    wanted,
    wasChecked: !wanted,
    shownCheckedAt: null,
  });
  const first = checks.rememberPressedChecks(4, [press(41, true)]);
  assert.deepEqual(writtenIds(), ["item-41"]);
  mock.timers.tick(10);
  const second = checks.rememberPressedChecks(4, [press(41, false)]);
  checks.forgetPressedChecks(4, "item", [41], first);
  assert.equal(written()[0].wanted, false);
  // 押す前の状態は、先に覚えたものを残す
  assert.equal(written()[0].was_checked, false);
  checks.forgetPressedChecks(4, "item", [41], second);
  assert.equal(stored.has(KEY), false);

  const pressedAt = checks.rememberPressedChecks(4, [press(42, true)]);
  checks.holdUnsentCheck(4, {
    ...press(42, true),
    before: item(42),
    attempted: true,
  });
  checks.forgetPressedChecks(4, "item", [42], pressedAt);
  assert.deepEqual(writtenIds(), ["item-42"]);
});

test("端末に覚える内容に、名前・メモ・人の名前を入れない", () => {
  assert.deepEqual(Object.keys(written()[0]).sort(), [
    "id",
    "kind",
    "list_id",
    "pressed_at",
    "shown_checked_at",
    "wanted",
    "was_checked",
  ]);
  assert.doesNotMatch(stored.get(KEY), /牛乳|低脂肪|ママ/);
});

test("別のタブで押し直したらその状態を送り、送れた・手放したらこのタブでも手放す", () => {
  let changes = 0;
  const stop = checks.subscribeUnsentChecks(4, () => (changes += 1));
  const fromOtherTab = (value, key = KEY) => {
    if (value === null) stored.delete(KEY);
    else stored.set(KEY, JSON.stringify(value));
    listeners.get("storage")({ key });
  };
  fromOtherTab([{ ...written()[0], wanted: false }, entry(4, 43)]);
  assert.equal(checks.unsentCheckOf(4, "item", 42).wanted, false);
  // 別のタブが新しく残した分は、そのタブが送る
  assert.equal(checks.unsentCheckCount(4), 1);
  assert.equal(changes, 0);
  // ほかの設定が変わった合図では、何もしない
  listeners.get("storage")({ key: "mochikore:text-size:list" });
  assert.equal(checks.unsentCheckCount(4), 1);
  fromOtherTab(null);
  assert.equal(checks.unsentCheckCount(4), 0);
  assert.equal(changes, 1);
  stop();
});

test("ログアウトで忘れたら、移る前に失敗した保存があっても覚えない", () => {
  checks.rememberPressedChecks(5, [
    { kind: "item", id: 51, wanted: true, wasChecked: false },
  ]);
  assert.equal(stored.has(KEY), true);
  memory.forgetUnsentChecks();
  assert.equal(stored.has(KEY), false);
  checks.rememberPressedChecks(5, [
    { kind: "item", id: 52, wanted: true, wasChecked: false },
  ]);
  assert.equal(stored.has(KEY), false);
});
