import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkHistoryDateLabel,
  daysSinceChecked,
  lastChecked,
} from "../src/features/lists/lastChecked.ts";

test("チェックしたことがない項目には何も出さない", () => {
  assert.equal(lastChecked(null, "2026-12-18"), null);
});

test("前回のチェックは「今日」「n日前」だけで、日付を出さない（D-244）", () => {
  // 日本時間の 12/18 9:00
  assert.equal(lastChecked("2026-12-18T00:00:00Z", "2026-12-18"), "今日");
  assert.equal(lastChecked("2026-12-17T03:00:00Z", "2026-12-18"), "1日前");
  assert.equal(lastChecked("2026-12-14T03:00:00Z", "2026-12-18"), "4日前");
  assert.equal(lastChecked("2025-12-18T03:00:00Z", "2026-12-18"), "365日前");
});

test("日付の境目は日本時間で数える（D-89）", () => {
  // UTC では 12/17 の 15:30 だが、日本時間では 12/18 の 0:30
  assert.equal(lastChecked("2026-12-17T15:30:00Z", "2026-12-18"), "今日");
  // 日本時間の 12/17 23:59
  assert.equal(lastChecked("2026-12-17T14:59:00Z", "2026-12-18"), "1日前");
});

test("端末の時計がずれて先の日付になっても「今日」にする", () => {
  assert.equal(lastChecked("2026-12-19T03:00:00Z", "2026-12-18"), "今日");
});

test("チェックの履歴は年・月日・曜日。今年の分も年を出し、月日は2桁（D-249）", () => {
  assert.equal(
    checkHistoryDateLabel("2026-12-19T03:00:00Z"),
    "2026/12/19（土）",
  );
  assert.equal(
    checkHistoryDateLabel("2026-12-09T03:00:00Z"),
    "2026/12/09（水）",
  );
  assert.equal(
    checkHistoryDateLabel("2025-12-31T03:00:00Z"),
    "2025/12/31（水）",
  );
});

test("チェックの履歴の日付と曜日も日本時間で決める（D-89）", () => {
  // UTC では 12/18（金）の 15:30 だが、日本時間では 12/19（土）の 0:30
  assert.equal(
    checkHistoryDateLabel("2026-12-18T15:30:00Z"),
    "2026/12/19（土）",
  );
  // UTC では 2025/12/31 の 15:00 だが、日本時間では 2026/1/1（木）
  assert.equal(
    checkHistoryDateLabel("2025-12-31T15:00:00Z"),
    "2026/01/01（木）",
  );
});

test("前回からの日数は日本時間の日付で数え、先の日付でも0にする（D-278）", () => {
  assert.equal(daysSinceChecked("2026-12-17T15:30:00Z", "2026-12-18"), 0);
  assert.equal(daysSinceChecked("2026-12-17T14:59:00Z", "2026-12-18"), 1);
  assert.equal(daysSinceChecked("2026-11-30T03:00:00Z", "2027-01-01"), 32);
  assert.equal(daysSinceChecked("2026-12-20T03:00:00Z", "2026-12-18"), 0);
});
