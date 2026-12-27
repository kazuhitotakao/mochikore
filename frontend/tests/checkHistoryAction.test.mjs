import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  NEWER_CHECK_MESSAGE,
  checkHistoryAction,
  checkHistoryConfirm,
  keptNewerCheck,
} = await import("../src/features/lists/checkHistoryAction.ts");

// D-283：いちばん新しい履歴で、項目が今チェック済みのときだけ「チェックを取り消す」
test("いちばん新しい履歴は、チェック済みなら取り消し、外れていれば削除", () => {
  assert.equal(checkHistoryAction(0, true), "cancel");
  assert.equal(checkHistoryAction(0, false), "delete");
});

test("それより前の履歴は、チェック済みでも削除（チェックは変えない）", () => {
  assert.equal(checkHistoryAction(1, true), "delete");
  assert.equal(checkHistoryAction(9, false), "delete");
});

test("確認の文は、操作ごとに見出し・本文・実行のボタンを変える", () => {
  const cancel = checkHistoryConfirm("cancel", "2026/12/25（金）");
  assert.equal(cancel.title, "チェックの取り消し");
  assert.deepEqual(cancel.message, [
    "2026/12/25（金）のチェックを取り消しますか？",
    "履歴から削除し、項目を未チェックに戻します。",
  ]);
  assert.equal(cancel.confirmLabel, "チェックを取り消す");

  const remove = checkHistoryConfirm("delete", "2026/12/21（月）");
  assert.equal(remove.title, "履歴の削除");
  assert.deepEqual(remove.message, [
    "2026/12/21（月）の履歴を削除しますか？",
    "項目は削除されません。",
  ]);
  assert.equal(remove.confirmLabel, "削除する");
});

test("取り消した後もチェック済みのままなら、後からのチェックが残ったと知らせる", () => {
  assert.equal(keptNewerCheck("cancel", true), true);
  // 取り消せた・履歴だけを消した（チェックは変えない）ときは知らせない
  assert.equal(keptNewerCheck("cancel", false), false);
  assert.equal(keptNewerCheck("delete", true), false);
  assert.equal(keptNewerCheck("delete", false), false);
  assert.equal(
    NEWER_CHECK_MESSAGE,
    "新しいチェックがあるため、チェックは外していません。",
  );
});
