import assert from "node:assert/strict";
import { test } from "node:test";
import {
  keepsCheckRecord,
  opensRecheckWindow,
} from "../src/features/lists/checkRecord.ts";

const now = Date.parse("2026-12-19T03:00:00Z");

test("外してから1分以内の付け直しは、前の記録を残す（D-245）", () => {
  assert.equal(keepsCheckRecord(now - 1_000, now), true);
  assert.equal(keepsCheckRecord(now - 60_000, now), true);
});

test("1分を過ぎた付け直しと、外した覚えのない項目は、新しく記録する", () => {
  assert.equal(keepsCheckRecord(now - 60_001, now), false);
  assert.equal(keepsCheckRecord(undefined, now), false);
});

test("前のチェックから1分を過ぎて外したら、外した時刻を覚える", () => {
  assert.equal(opensRecheckWindow("2026-12-16T03:00:00Z", now), true);
  assert.equal(opensRecheckWindow("2026-12-19T02:58:59Z", now), true);
});

test("チェックの記録がない項目は残す記録がないので、覚えない（D-288）", () => {
  assert.equal(opensRecheckWindow(null, now), false);
});

test("付けてから1分以内に外したのは付け間違いの取り消しなので、覚えない（D-122）", () => {
  assert.equal(opensRecheckWindow("2026-12-19T02:59:30Z", now), false);
  assert.equal(opensRecheckWindow("2026-12-19T02:59:00Z", now), false);
});
