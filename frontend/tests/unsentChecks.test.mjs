import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./resolveSource.mjs";

// 送り直しのタイマー・通信の時間切れのタイマーと時計を、テストから進める
mock.timers.enable({ apis: ["setTimeout", "Date"] });

const {
  CHECK_SAVE_TIMEOUT_MS,
  dropUnsentChecks,
  flushUnsentChecks,
  hasUnsentChecks,
  holdUnsentCheck,
  isConnectionFailure,
  reconcileUnsentChecks,
  subscribeUnsentChecks,
  unsentCheckCount,
  unsentCheckOf,
  watchUnsentResults,
  withUnsentChecks,
} = await import("../src/features/lists/unsentChecks.ts");
const { waitForItemSaves } =
  await import("../src/features/lists/itemSaveQueue.ts");
const { savedCheckedAt } = await import("../src/features/lists/savedChecks.ts");
const { clientApi } = await import("../src/lib/api/client.ts");
const { ApiError } = await import("../src/lib/api/errors.ts");

const OLD = "2026-12-01T00:00:00.000000Z";
const SHOWN = "2026-12-30T01:00:00.000Z";
const SAVED = "2026-12-30T01:05:00.000000Z";

let lastListId = 1000;
const newListId = () => (lastListId += 1);

function item(id, fields = {}) {
  return {
    id,
    name: `項目${id}`,
    memo: null,
    group_id: null,
    above_group_id: null,
    sort_order: id,
    is_checked: false,
    is_hidden: false,
    last_checked_at: null,
    previous_checked_at: null,
    checked_by: null,
    ...fields,
  };
}

// 項目のチェックを残す。before は押す前の項目
function hold(listId, before, fields = {}) {
  return holdUnsentCheck(listId, {
    kind: "item",
    id: before.id,
    wanted: !before.is_checked,
    wasChecked: before.is_checked,
    before,
    shownCheckedAt: before.is_checked ? before.last_checked_at : SHOWN,
    attempted: true,
    ...fields,
  });
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// 通信を差し替える。respond は (url, 送った内容) から応答を返す（投げると、つながらなかったことになる）
function fakeFetch(respond) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const call = {
      url,
      method: init.method,
      body: JSON.parse(init.body),
      signal: init.signal,
    };
    calls.push(call);
    return respond(call);
  };
  return calls;
}

// 保存できたときの Laravel の応答（チェックを付けたら、前回のチェックを Laravel の時刻にする）
function savedResponse({ url, body }) {
  const id = Number(url.split("/")[3]);
  if (url.endsWith("/check")) return new Response(null, { status: 204 });
  return json(200, {
    data: item(id, {
      is_checked: body.is_checked,
      last_checked_at: body.is_checked ? SAVED : OLD,
    }),
  });
}

function watch(listId) {
  const sent = [];
  const refused = [];
  const stop = watchUnsentResults(listId, {
    onSent: (check, saved) => sent.push({ check, saved }),
    onRefused: (check, failure) => refused.push({ check, failure }),
  });
  return { sent, refused, stop };
}

// 後片付け：残したチェックを手放し、送り直しのタイマーを終わらせる（次のテストを、最初の間隔から始める）
async function cleanUp(...listIds) {
  for (const listId of listIds) {
    await waitForItemSaves(listId);
    dropUnsentChecks(listId);
  }
  mock.timers.tick(60_000);
  for (const listId of listIds) await waitForItemSaves(listId);
}

test("待てば送れる失敗だけを、送らずに残す", () => {
  for (const status of [0, 502, 503, 504]) {
    assert.equal(
      isConnectionFailure(new ApiError(status, "server_error", "")),
      true,
    );
  }
  for (const status of [401, 403, 404, 409, 422, 429, 500]) {
    assert.equal(
      isConnectionFailure(new ApiError(status, "server_error", "")),
      false,
    );
  }
  assert.equal(isConnectionFailure(new TypeError("Failed to fetch")), false);
});

test("残したチェックを数え、項目ごとに最後の状態だけを持つ", async () => {
  const listId = newListId();
  fakeFetch(() => {
    throw new TypeError("offline");
  });
  let changes = 0;
  const stop = subscribeUnsentChecks(listId, () => (changes += 1));
  assert.equal(hasUnsentChecks(listId), false);

  hold(listId, item(1));
  hold(listId, item(2));
  assert.equal(unsentCheckCount(listId), 2);
  assert.equal(changes, 2);

  // 同じ項目を押し直したら、件数は増えず、送る状態だけが替わる。押す前の状態は先に残したもの
  const again = hold(listId, item(1, { is_checked: true }), {
    attempted: false,
  });
  assert.equal(unsentCheckCount(listId), 2);
  assert.equal(again.wanted, false);
  assert.equal(again.wasChecked, false);
  assert.equal(again.before.is_checked, false);
  // 一度送ろうとしたチェックは、元の状態へ戻しても手放さない（届いたか分からないので、最後の状態を送る）
  assert.equal(unsentCheckOf(listId, "item", 1).wanted, false);

  stop();
  await cleanUp(listId);
  assert.equal(unsentCheckCount(listId), 0);
});

test("一度も送ろうとしていないチェックは、元の状態へ押し直したら送らない", async () => {
  const listId = newListId();
  fakeFetch(() => {
    throw new TypeError("offline");
  });
  // 先に残したチェックの後ろに、送らずに並べたチェック
  hold(listId, item(1));
  await waitForItemSaves(listId);
  holdUnsentCheck(listId, {
    kind: "item",
    id: 2,
    wanted: true,
    wasChecked: false,
    before: item(2),
    shownCheckedAt: SHOWN,
    attempted: false,
  });
  await waitForItemSaves(listId);
  assert.equal(unsentCheckOf(listId, "item", 2).attempted, false);

  holdUnsentCheck(listId, {
    ...unsentCheckOf(listId, "item", 2),
    wanted: false,
    attempted: false,
  });
  assert.equal(unsentCheckOf(listId, "item", 2), undefined);
  assert.equal(unsentCheckCount(listId), 1);
  await cleanUp(listId);
});

test("送れなかった直後に並べたチェックは、次の送り直しに任せる。間が空いていれば、待たずに送ってみる", async () => {
  const listId = newListId();
  const calls = fakeFetch(() => {
    throw new TypeError("offline");
  });
  const later = (id) =>
    holdUnsentCheck(listId, {
      kind: "item",
      id,
      wanted: true,
      wasChecked: false,
      before: item(id),
      shownCheckedAt: SHOWN,
      attempted: false,
    });
  // 1件目は今送れなかった。直後に並べた2件目では、送ってみない
  hold(listId, item(1));
  later(2);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 0);

  // 5秒後の送り直し（先頭の1件だけ試して、送れない）。その直後に並べた3件目でも、送ってみない
  mock.timers.tick(5_000);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 1);
  later(3);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 1);

  // 送れなかってから5秒たった後に押したら、次の送り直し（10秒後）を待たずに送ってみる
  mock.timers.tick(5_000);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 1);
  later(4);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 2);
  assert.equal(unsentCheckCount(listId), 4);
  await cleanUp(listId);
});

test("残したチェックを、リストの内容に重ねて出す", async () => {
  const listId = newListId();
  fakeFetch(() => {
    throw new TypeError("offline");
  });
  const contents = {
    title: "買い物",
    items: [
      item(1, { last_checked_at: OLD }),
      item(2, { is_checked: true, last_checked_at: OLD }),
      item(3),
    ],
    groups: [{ id: 7, name: "空", is_checked: false }],
  };
  // 残していなければ、同じものを返す（描き直さない）
  assert.equal(withUnsentChecks(listId, contents), contents);

  hold(listId, contents.items[0]);
  hold(listId, contents.items[1]);
  holdUnsentCheck(listId, {
    kind: "group",
    id: 7,
    wanted: true,
    wasChecked: false,
    before: null,
    shownCheckedAt: null,
    attempted: true,
  });
  const shown = withUnsentChecks(listId, contents);
  assert.equal(shown.title, "買い物");
  // 付けたチェック：前回のチェックは、画面に出していた端末の時刻。それまでの前回は1つ前へ
  assert.equal(shown.items[0].is_checked, true);
  assert.equal(shown.items[0].last_checked_at, SHOWN);
  assert.equal(shown.items[0].previous_checked_at, OLD);
  // 外したチェック：前回のチェックは残る
  assert.equal(shown.items[1].is_checked, false);
  assert.equal(shown.items[1].last_checked_at, OLD);
  // 残していない項目は、同じもの
  assert.equal(shown.items[2], contents.items[2]);
  assert.equal(shown.groups[0].is_checked, true);
  // 元の内容は変えない
  assert.equal(contents.items[0].is_checked, false);

  // 元の状態へ押し直したチェックは、前回のチェックも押す前のまま出す（画面に残った端末の時刻を出さない）
  hold(listId, shown.items[0], { attempted: false });
  const back = withUnsentChecks(listId, { ...contents, items: shown.items });
  assert.equal(back.items[0].is_checked, false);
  assert.equal(back.items[0].last_checked_at, OLD);
  assert.equal(back.items[0].previous_checked_at, null);
  await cleanUp(listId);
});

test("読み直した内容に合わせる：消された項目は手放し、同じ状態になっていた項目は、その記録のまま出して送る", async () => {
  const listId = newListId();
  fakeFetch(() => {
    throw new TypeError("offline");
  });
  hold(listId, item(1));
  hold(listId, item(2));
  hold(listId, item(3));
  await waitForItemSaves(listId);
  // 送ろうとしないまま並べたチェック（4・5）と、空のグループのチェック（7・8・9）
  for (const id of [4, 5]) {
    holdUnsentCheck(listId, {
      kind: "item",
      id,
      wanted: true,
      wasChecked: false,
      before: item(id),
      shownCheckedAt: SHOWN,
      attempted: false,
    });
  }
  for (const id of [7, 8, 9]) {
    holdUnsentCheck(listId, {
      kind: "group",
      id,
      wanted: true,
      wasChecked: false,
      before: null,
      shownCheckedAt: null,
      attempted: false,
    });
  }
  await waitForItemSaves(listId);
  assert.equal(unsentCheckCount(listId), 8);

  const byOther = { display_name: "パパ", color: 1 };
  const latest = {
    items: [
      // 1 は消された。2 はほかのメンバーが先に付けた
      item(2, {
        is_checked: true,
        last_checked_at: SAVED,
        checked_by: byOther,
      }),
      // 3 は名前が変わった
      item(3, { name: "牛乳 2本" }),
      // 4 もほかのメンバーが先に付けた（こちらは一度も送ろうとしていない）
      item(4, {
        is_checked: true,
        last_checked_at: SAVED,
        checked_by: byOther,
      }),
      item(5),
      // グループ8には項目が入った。グループ9は隠した項目だけ（空のまま）
      item(81, { group_id: 8 }),
      item(91, { group_id: 9, is_hidden: true }),
    ],
    groups: [
      { id: 8, name: "入った", is_checked: false },
      { id: 9, name: "空", is_checked: false },
    ],
  };
  reconcileUnsentChecks(listId, latest);

  assert.equal(unsentCheckOf(listId, "item", 1), undefined);
  // 同じ状態になっていても手放さない（ほかのメンバーがまた変えても、後から届く自分のチェックを残すため。
  // 届いたときに同じ状態なら、Laravel は記録を変えない）。押す前の状態だけを、今の内容に替える
  assert.equal(unsentCheckOf(listId, "item", 2).wanted, true);
  assert.equal(unsentCheckOf(listId, "item", 2).wasChecked, true);
  assert.equal(unsentCheckOf(listId, "item", 3).before.name, "牛乳 2本");
  assert.equal(unsentCheckOf(listId, "item", 4).wanted, true);
  assert.equal(unsentCheckOf(listId, "item", 4).wasChecked, true);
  assert.equal(unsentCheckOf(listId, "item", 5).wanted, true);
  assert.equal(unsentCheckCount(listId), 5);
  // 消されたグループ・項目が入ったグループのチェックは送らない
  assert.equal(unsentCheckOf(listId, "group", 7), undefined);
  assert.equal(unsentCheckOf(listId, "group", 8), undefined);
  assert.equal(unsentCheckOf(listId, "group", 9).wanted, true);

  // ほかのメンバーが付けた記録は、そのまま出す
  const shown = withUnsentChecks(listId, latest);
  assert.deepEqual(shown.items[0], latest.items[0]);
  assert.deepEqual(shown.items[2], latest.items[2]);
  assert.equal(shown.items[1].is_checked, true);
  assert.equal(shown.items[3].is_checked, true);
  assert.equal(shown.groups[1].is_checked, true);

  // 後から押し直すと、今の Laravel の状態（ほかのメンバーが付けた）から外す操作になる
  const off = holdUnsentCheck(listId, {
    ...unsentCheckOf(listId, "item", 4),
    wanted: false,
    attempted: false,
  });
  assert.equal(off.wanted, false);
  assert.equal(unsentCheckOf(listId, "item", 4).wanted, false);
  await cleanUp(listId);
});

test("通信が戻ったら、押した順に1件ずつ送り、送れたら手放す", async () => {
  const listId = newListId();
  let online = false;
  let sending = 0;
  let together = 0;
  const calls = fakeFetch(async (call) => {
    if (!online) throw new TypeError("offline");
    sending += 1;
    together = Math.max(together, sending);
    await Promise.resolve();
    sending -= 1;
    return savedResponse(call);
  });
  const results = watch(listId);
  hold(listId, item(3));
  hold(listId, item(1, { is_checked: true, last_checked_at: OLD }));
  holdUnsentCheck(listId, {
    kind: "group",
    id: 7,
    wanted: true,
    wasChecked: false,
    before: null,
    shownCheckedAt: null,
    attempted: true,
  });
  hold(listId, item(2));
  // 残しただけでは送らない（送り直しは、間を空けてから）
  await waitForItemSaves(listId);
  assert.equal(calls.length, 0);

  // 5秒後に送ってみる。通信できなければ、先頭の1件だけ試して残す
  mock.timers.tick(5_000);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 1);
  assert.equal(unsentCheckCount(listId), 4);

  // 次は10秒後
  online = true;
  mock.timers.tick(9_999);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 1);
  mock.timers.tick(1);
  await waitForItemSaves(listId);

  assert.deepEqual(
    calls.slice(1).map(({ url, method, body }) => [url, method, body]),
    [
      ["/api/items/3", "PATCH", { is_checked: true }],
      ["/api/items/1", "PATCH", { is_checked: false }],
      ["/api/groups/7/check", "PATCH", { is_checked: true }],
      ["/api/items/2", "PATCH", { is_checked: true }],
    ],
  );
  assert.equal(together, 1);
  assert.equal(unsentCheckCount(listId), 0);
  assert.deepEqual(
    results.sent.map(({ check, saved }) => [check.kind, check.id, saved?.id]),
    [
      ["item", 3, 3],
      ["item", 1, 1],
      ["group", 7, undefined],
      ["item", 2, 2],
    ],
  );
  assert.equal(results.refused.length, 0);
  // D-280：画面に出していた端末の時刻を、保存できた日時に直せる
  assert.equal(savedCheckedAt(3, SHOWN), SAVED);
  results.stop();
  await cleanUp(listId);
});

test("送れない間は、5秒・10秒・20秒・30秒と間を空けて送り直す。送れたら、次の失敗は5秒から", async () => {
  const listId = newListId();
  let online = false;
  const calls = fakeFetch((call) => {
    if (!online) throw new TypeError("offline");
    return savedResponse(call);
  });
  hold(listId, item(1));
  for (const [wait, count] of [
    [5_000, 1],
    [10_000, 2],
    [20_000, 3],
    [30_000, 4],
    [30_000, 5],
  ]) {
    mock.timers.tick(wait - 1);
    await waitForItemSaves(listId);
    assert.equal(calls.length, count - 1);
    mock.timers.tick(1);
    await waitForItemSaves(listId);
    assert.equal(calls.length, count);
  }

  // 利用者が押したとき（flushUnsentChecks）は、待たずに送る
  online = true;
  flushUnsentChecks(listId);
  await waitForItemSaves(listId);
  assert.equal(unsentCheckCount(listId), 0);
  mock.timers.tick(60_000);

  online = false;
  hold(listId, item(2));
  mock.timers.tick(5_000);
  await waitForItemSaves(listId);
  assert.equal(calls.length, 7);
  await cleanUp(listId);
});

test("通信のほかの理由で保存できなかったチェックは手放し、押す前に戻せるように知らせる", async () => {
  const listId = newListId();
  const calls = fakeFetch(({ url }) => {
    if (url === "/api/items/1") {
      return json(422, {
        code: "validation_error",
        message: "入力内容を確認してください。",
        errors: { is_checked: ["だめ"] },
      });
    }
    if (url === "/api/items/2") {
      return json(404, { code: "not_found", message: "見つかりません。" });
    }
    return savedResponse({ url, body: { is_checked: true } });
  });
  const results = watch(listId);
  hold(listId, item(1, { last_checked_at: OLD }));
  hold(listId, item(2));
  hold(listId, item(3));
  flushUnsentChecks(listId);
  await waitForItemSaves(listId);

  // 断られても、後ろのチェックは送る
  assert.equal(calls.length, 3);
  assert.equal(unsentCheckCount(listId), 0);
  assert.deepEqual(
    results.refused.map(({ check, failure }) => [check.id, failure.status]),
    [
      [1, 422],
      [2, 404],
    ],
  );
  assert.equal(results.refused[0].check.before.last_checked_at, OLD);
  assert.deepEqual(
    results.sent.map(({ check }) => check.id),
    [3],
  );
  results.stop();
  await cleanUp(listId);
});

test("画面を開いていない間に断られたチェックは、次に開いたときに知らせる", async () => {
  const listId = newListId();
  fakeFetch(() => json(500, { code: "server_error", message: "失敗" }));
  hold(listId, item(1));
  flushUnsentChecks(listId);
  await waitForItemSaves(listId);
  assert.equal(unsentCheckCount(listId), 0);

  const first = watch(listId);
  assert.deepEqual(
    first.refused.map(({ check, failure }) => [check.id, failure.status]),
    [[1, 500]],
  );
  first.stop();
  // 一度知らせたら、もう知らせない
  const second = watch(listId);
  assert.equal(second.refused.length, 0);
  second.stop();
  await cleanUp(listId);
});

test("送っている間に押し直したら、最後の状態を送り直す", async () => {
  const listId = newListId();
  let release;
  const calls = fakeFetch(async (call) => {
    if (calls.length === 1) {
      await new Promise((resolve) => (release = resolve));
    }
    return savedResponse(call);
  });
  const results = watch(listId);
  hold(listId, item(1));
  flushUnsentChecks(listId);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 1);

  // 付けたチェックを送っている間に外した
  hold(listId, item(1, { is_checked: true }), { attempted: false });
  release();
  await waitForItemSaves(listId);

  assert.deepEqual(
    calls.map(({ body }) => body.is_checked),
    [true, false],
  );
  assert.equal(unsentCheckCount(listId), 0);
  // 結果を知らせるのは、最後の状態が届いたときの1回だけ
  assert.deepEqual(
    results.sent.map(({ saved }) => saved.is_checked),
    [false],
  );
  results.stop();
  await cleanUp(listId);
});

test("送っている間に手放したチェックの結果は使わない", async () => {
  const listId = newListId();
  let release;
  const calls = fakeFetch(async (call) => {
    await new Promise((resolve) => (release = resolve));
    return savedResponse(call);
  });
  const results = watch(listId);
  hold(listId, item(1));
  flushUnsentChecks(listId);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 1);

  // チェックを全部外した（API-13）など
  dropUnsentChecks(listId);
  release();
  await waitForItemSaves(listId);
  assert.equal(results.sent.length, 0);
  assert.equal(results.refused.length, 0);
  results.stop();
  await cleanUp(listId);
});

test("ログインが切れていたら、どのリストのチェックも手放して、開いている画面から案内する", async () => {
  const listId = newListId();
  const otherListId = newListId();
  const calls = fakeFetch(() =>
    json(401, { code: "unauthenticated", message: "ログインしてください。" }),
  );
  const results = watch(listId);
  hold(listId, item(1));
  hold(listId, item(2));
  hold(otherListId, item(3));
  flushUnsentChecks(listId);
  await waitForItemSaves(listId);

  assert.equal(calls.length, 1);
  assert.equal(unsentCheckCount(listId), 0);
  assert.equal(unsentCheckCount(otherListId), 0);
  assert.deepEqual(
    results.refused.map(({ failure }) => failure.status),
    [401],
  );
  results.stop();
  await cleanUp(listId, otherListId);
});

test("返事を待つ時間を過ぎたら打ち切り、つながらなかったときと同じ失敗にする", async () => {
  // 返事が来ない通信。打ち切られたら失敗する
  const calls = fakeFetch(
    ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  );
  const request = clientApi("/items/1", {
    method: "PATCH",
    body: { is_checked: true },
    timeoutMs: CHECK_SAVE_TIMEOUT_MS,
  });
  const outcome = request.then(
    () => "saved",
    (failure) => failure,
  );
  mock.timers.tick(CHECK_SAVE_TIMEOUT_MS - 1);
  await Promise.resolve();
  assert.equal(calls[0].signal.aborted, false);
  mock.timers.tick(1);
  const failure = await outcome;
  assert.equal(failure.status, 0);
  assert.equal(isConnectionFailure(failure), true);
});

test("待つ時間を決めていない通信は、打ち切らない", async () => {
  const calls = fakeFetch((call) => savedResponse(call));
  const saved = await clientApi("/items/1", {
    method: "PATCH",
    body: { is_checked: true },
  });
  assert.equal(saved.is_checked, true);
  assert.equal(calls[0].signal, undefined);
});
