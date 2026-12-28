import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { createRevisionReader, readFailed, shownCandidates } =
  await import("../src/features/saved-items/panelReads.ts");

const MILK = { id: 1, name: "牛乳" };
const EGG = { id: 2, name: "卵" };

// 呼ぶたびに、後から結果を決められる通信を作る
function fakeFetch() {
  const calls = [];
  const fetchRevision = (userActivity) =>
    new Promise((resolve, reject) => {
      calls.push({ userActivity, resolve, reject });
    });
  return { calls, fetchRevision };
}

// D-298：出せる候補は、通信できないときも出す
test("今の読み込みで読めた候補を出す", () => {
  const loaded = { key: "1-0", rows: [MILK] };
  assert.deepEqual(shownCandidates(loaded, "1-0", [EGG]), loaded);
});

test("読んでいる間は、前に読んだ候補を出す。なければ読み込み中", () => {
  assert.deepEqual(shownCandidates(null, "1-0", [EGG]), {
    key: "1-0",
    rows: [EGG],
  });
  assert.equal(shownCandidates(null, "1-0", undefined), null);
  // 前の読み込み（別のカテゴリー・読み直す前）の結果は出さない
  assert.equal(
    shownCandidates({ key: "2-0", rows: [MILK] }, "1-0", undefined),
    null,
  );
});

test("読み直しに失敗しても、前に読んだ候補があれば出したままにする", () => {
  const failed = { key: "1-0", failed: true };
  assert.deepEqual(shownCandidates(failed, "1-0", [EGG]), {
    key: "1-0",
    rows: [EGG],
  });
  // 前に読んだ候補が0件でも、読めていたものとして出す（「候補はありません」になる）
  assert.deepEqual(shownCandidates(failed, "1-0", []), {
    key: "1-0",
    rows: [],
  });
});

test("出せる候補がなく、読み込みに失敗したときだけ失敗の印を返す", () => {
  const failed = { key: "1-0", failed: true };
  assert.deepEqual(shownCandidates(failed, "1-0", undefined), failed);
});

test("読み直すのは、今の読み込みが失敗したときだけ", () => {
  assert.equal(readFailed({ key: "1-0", failed: true }, "1-0"), true);
  // 前に読んだ候補を出している間の失敗も、読み直す対象
  assert.equal(readFailed({ key: "1-0", rows: [MILK] }, "1-0"), false);
  assert.equal(readFailed(null, "1-0"), false);
  // 読み直しを始めた後（key が変わった）は、読んでいる途中なので読み直さない
  assert.equal(readFailed({ key: "1-0", failed: true }, "1-1"), false);
});

// D-298：版（grouping_revision）は、開いたとき・通信が戻ったとき・「追加」を押したときに読む
test("読んでいる途中にもう一度読んでも、通信は1回だけ", async () => {
  const { calls, fetchRevision } = fakeFetch();
  const revision = createRevisionReader(fetchRevision);
  assert.equal(revision.known(), null);
  assert.equal(revision.needsRead(), true);

  const opened = revision.read(true);
  // 開いたときの読み込みが終わる前に、通信が戻った合図・「追加」が来た
  assert.equal(revision.needsRead(), false);
  const pressed = revision.read(true);
  assert.equal(calls.length, 1);

  calls[0].resolve(7);
  assert.equal(await opened, 7);
  assert.equal(await pressed, 7);
  assert.equal(revision.known(), 7);
  // 読めた後は、通信が戻っても読み直さない
  assert.equal(revision.needsRead(), false);
});

test("読めなかったら、待っていた全員に失敗を伝え、自分では送り直さない", async () => {
  const { calls, fetchRevision } = fakeFetch();
  const revision = createRevisionReader(fetchRevision);

  const opened = revision.read(true);
  const pressed = revision.read(true);
  calls[0].reject(new Error("offline"));
  await assert.rejects(opened, /offline/);
  await assert.rejects(pressed, /offline/);

  assert.equal(revision.known(), null);
  assert.equal(revision.needsRead(), true);
  assert.equal(calls.length, 1);
});

test("失敗の後は、次に読んだときにもう一度送る", async () => {
  const { calls, fetchRevision } = fakeFetch();
  const revision = createRevisionReader(fetchRevision);

  const opened = revision.read(true);
  calls[0].reject(new Error("offline"));
  await assert.rejects(opened);

  // 通信が戻った合図での読み直しは、自動の通信として送る（D-36）
  const reread = revision.read(false);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].userActivity, false);
  calls[1].resolve(9);
  assert.equal(await reread, 9);
  assert.equal(revision.known(), 9);
});

test("409 の後に読み直した版を入れると、その版を使う", async () => {
  const { calls, fetchRevision } = fakeFetch();
  const revision = createRevisionReader(fetchRevision);
  const opened = revision.read(true);
  calls[0].resolve(3);
  await opened;

  revision.set(4);
  assert.equal(revision.known(), 4);
  assert.equal(revision.needsRead(), false);
  assert.equal(calls.length, 1);
});
