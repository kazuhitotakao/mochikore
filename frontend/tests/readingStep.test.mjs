import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { DETAILED_FOUND_NOTHING_MESSAGE, reviewOf, stepAfterReading } =
  await import("../src/features/photo-reading/readingStep.ts");

const photo = { src: "data:image/jpeg;base64,", width: 1, height: 1 };
let readingId = 0;
const reading = (result) => ({ reading_id: (readingId += 1), result });
const first = (result) => stepAfterReading(photo, reading(result), null).step;

test("ふだんの読み取りでは、結果ごとの面へ進み、「くわしく読む」をまだ使える", () => {
  for (const [result, name] of [
    ["ok", "review"],
    ["no_items", "failed"],
    ["unreadable", "failed"],
  ]) {
    const { step, error } = stepAfterReading(photo, reading(result), null);
    assert.equal(step.name, name);
    assert.equal(step.isDetailed, false);
    assert.equal(error, null);
  }
});

test("くわしく読めたら、どちらの面からでも結果を入れ替え、もう使えない", () => {
  for (const previous of [first("ok"), first("unreadable")]) {
    const detailed = reading("ok");
    const { step, error } = stepAfterReading(photo, detailed, previous);
    assert.equal(step.name, "review");
    assert.equal(step.reading, detailed);
    assert.equal(step.isDetailed, true);
    assert.equal(error, null);
  }
});

test("くわしく読んでも項目がなければ、確認画面の前の結果を残して知らせる", () => {
  const previous = first("ok");
  for (const result of ["no_items", "unreadable"]) {
    const { step, error } = stepAfterReading(photo, reading(result), previous);
    assert.equal(step.name, "review");
    // 登録に使う番号も、前のまま
    assert.equal(step.reading, previous.reading);
    assert.equal(step.isDetailed, true);
    assert.equal(error, DETAILED_FOUND_NOTHING_MESSAGE);
  }
});

test("読み取れなかった写真をくわしく読んでも読み取れなければ、新しい理由を出す", () => {
  const { step, error } = stepAfterReading(
    photo,
    reading("no_items"),
    first("unreadable"),
  );
  assert.equal(step.name, "failed");
  assert.equal(step.failure, "no_items");
  assert.equal(step.isDetailed, true);
  assert.equal(error, null);
});

test("くわしく読んでいる間も、確認画面は開いたままにする", () => {
  const review = first("ok");
  assert.equal(reviewOf(review), review);
  assert.equal(reviewOf({ name: "reading", photo, previous: review }), review);
  assert.equal(
    reviewOf({ name: "reading", photo, previous: first("unreadable") }),
    null,
  );
  assert.equal(reviewOf({ name: "reading", photo, previous: null }), null);
  assert.equal(reviewOf({ name: "crop" }), null);
});
