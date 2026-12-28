import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { forgetReuse, rememberReuses, undoableReuse, undoReuseBody } =
  await import("../src/features/lists/undoableReuses.ts");

const FIVE_DAYS_AGO = "2026-12-23T01:00:00.000000Z";
const NOW = "2026-12-28T01:00:00.000000Z";

// 追加した後の項目（見えていて、チェックが外れている）
const added = (id, overrides = {}) => ({
  id,
  name: "牛乳",
  is_checked: false,
  is_hidden: false,
  last_checked_at: FIVE_DAYS_AGO,
  ...overrides,
});
const wasChecked = (id) => ({ id, was_checked: true, was_hidden: false });

// D-289：「選んで追加」から追加した項目だけ、「追加済み」の行から取り消せる
test("追加したままの項目だけ取り消せる", () => {
  rememberReuses([added(1), added(2)], [wasChecked(1)]);

  assert.deepEqual(undoableReuse(added(1)), wasChecked(1));
  // すでに今日のリストにあって、この追加で変わらなかった項目・追加していない項目
  assert.equal(undoableReuse(added(2)), null);
  assert.equal(undoableReuse(added(3)), null);
});

test("追加した後にチェックした・非表示にした項目は取り消せない", () => {
  rememberReuses([added(11)], [wasChecked(11)]);

  assert.equal(undoableReuse(added(11, { is_checked: true })), null);
  assert.equal(undoableReuse(added(11, { is_hidden: true })), null);
  // 買ってからチェックを外した（前回のチェックが新しい）
  assert.equal(undoableReuse(added(11, { last_checked_at: NOW })), null);
  // 押し間違いのチェックをすぐ外して、前回のチェックが元に戻ったら取り消せる（D-122）
  assert.deepEqual(undoableReuse(added(11)), wasChecked(11));
});

test("一度戻した項目は、もう一度追加するまで取り消せない", () => {
  rememberReuses([added(21)], [wasChecked(21)]);
  forgetReuse(21);
  assert.equal(undoableReuse(added(21)), null);

  const hidden = { id: 21, was_checked: true, was_hidden: true };
  rememberReuses([added(21)], [hidden]);
  assert.deepEqual(undoableReuse(added(21)), hidden);
});

test("追加する前の状態（チェック・非表示）だけを送る", () => {
  assert.deepEqual(undoReuseBody(wasChecked(1)), {
    is_checked: true,
    undo_reuse: true,
  });
  assert.deepEqual(
    undoReuseBody({ id: 1, was_checked: true, was_hidden: true }),
    { is_checked: true, is_hidden: true, undo_reuse: true },
  );
  assert.deepEqual(
    undoReuseBody({ id: 1, was_checked: false, was_hidden: true }),
    { is_hidden: true, undo_reuse: true },
  );
});
