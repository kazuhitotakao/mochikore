import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  forgetReopenedGroup,
  forgetReuse,
  isReuseUndone,
  rememberReuses,
  reopenedGroupOf,
  undoableReuse,
  undoReuseBody,
} = await import("../src/features/lists/undoableReuses.ts");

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

test("追加した後にチェックした・隠した項目は取り消せない", () => {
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

test("追加する前の状態（チェック・隠した状態）だけを送る", () => {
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

// D-293：隠したグループの中から追加した項目
const baby = { id: 7, was_checked: false, item_ids: [31, 32] };
const wasHidden = (id) => ({ id, was_checked: false, was_hidden: true });

test("写真の新しい項目を足すために再表示しただけのグループは、覚えない（D-307）", () => {
  const group = { id: 9, was_checked: false, item_ids: [41] };
  rememberReuses([added(42, { group_id: 7 })], [wasChecked(42)], [group]);
  // 個別に隠れた項目を、後から「いつもの」で追加した。取り消しても、グループごとは隠さない
  rememberReuses([added(41, { group_id: 9 })], [wasHidden(41)], []);
  assert.equal(
    reopenedGroupOf(added(41, { group_id: 9 }), wasHidden(41)),
    undefined,
  );
});

test("再表示したグループの前の状態は、そのグループの隠していた項目の取り消しにだけ添える（D-293）", () => {
  rememberReuses([added(31, { group_id: 7 })], [wasHidden(31)], [baby]);
  // 続けて追加した別の項目。グループはもう表示しているので、再表示したグループは届かない
  rememberReuses([added(33, { group_id: 7 })], [wasHidden(33)], []);

  assert.equal(
    reopenedGroupOf(added(31, { group_id: 7 }), wasHidden(31)),
    baby,
  );
  assert.equal(
    reopenedGroupOf(added(33, { group_id: 7 }), wasHidden(33)),
    baby,
  );
  // 見えていた項目・ほかのグループ・グループの外
  for (const [groupId, reused] of [
    [7, wasChecked(31)],
    [8, wasHidden(31)],
    [null, wasHidden(31)],
  ]) {
    assert.equal(
      reopenedGroupOf(added(31, { group_id: groupId }), reused),
      undefined,
    );
  }
  // 手で隠した・再表示した後は、古い状態へ戻さない
  forgetReopenedGroup(7);
  assert.equal(
    reopenedGroupOf(added(31, { group_id: 7 }), wasHidden(31)),
    undefined,
  );
});

test("再表示したグループは、隠した状態へ戻すときだけ送る（D-293）", () => {
  assert.deepEqual(undoReuseBody(wasHidden(31), baby), {
    is_hidden: true,
    undo_reuse: true,
    reopened_group: baby,
  });
  assert.deepEqual(undoReuseBody(wasChecked(31), baby), {
    is_checked: true,
    undo_reuse: true,
  });
});

test("取り消せたかは、チェックと隠れ方の両方で見る。グループごと隠れたときは、項目の is_hidden が false でもよい（D-293）", () => {
  const both = { was_checked: true, was_hidden: true };
  const undone = (saved, reused) => isReuseUndone(added(1, saved), reused);
  assert.equal(undone({ is_checked: true }, wasChecked(1)), true);
  assert.equal(undone({}, wasChecked(1)), false);
  assert.equal(undone({ is_checked: true, is_hidden: true }, both), true);
  assert.equal(undone({ is_checked: true, is_group_hidden: true }, both), true);
  // ほかのメンバーが先に買った・グループを隠した・変えた
  assert.equal(
    undone({ is_checked: true, is_group_hidden: false }, both),
    false,
  );
  assert.equal(undone({ is_group_hidden: true }, both), false);
  assert.equal(undone({}, wasHidden(1)), false);
});
