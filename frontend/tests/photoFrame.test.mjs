import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const {
  dragFrame,
  fitScale,
  outputSize,
  turnFrame,
  turnMatrix,
  turnedSize,
  wholeFrame,
} = await import("../src/features/photo-reading/photoFrame.ts");

const PHOTO = { width: 400, height: 300 };
const FRAME = { x: 100, y: 50, width: 200, height: 100 };
const MIN = 40;
const drag = (grip, dx, dy, photo = PHOTO, frame = FRAME) =>
  dragFrame(photo, frame, grip, dx, dy, MIN);

test("初めの枠は写真全体（SC-22-2）", () => {
  assert.deepEqual(wholeFrame(PHOTO), { x: 0, y: 0, width: 400, height: 300 });
});

test("枠の中を動かすと、大きさはそのまま、写真の端で止まる（SC-22-2）", () => {
  const whole = { x: 0, y: 0 };
  assert.deepEqual(drag(whole, 30, -20), { ...FRAME, x: 130, y: 30 });
  assert.deepEqual(drag(whole, -999, -999), { ...FRAME, x: 0, y: 0 });
  assert.deepEqual(drag(whole, 999, 999), { ...FRAME, x: 200, y: 200 });
});

test("辺を動かすと、その辺だけが動く（SC-22-2）", () => {
  // 横の辺は縦の動きを、縦の辺は横の動きを受けない
  assert.deepEqual(drag({ x: -1, y: 0 }, -30, 70), {
    x: 70,
    y: 50,
    width: 230,
    height: 100,
  });
  assert.deepEqual(drag({ x: 1, y: 0 }, 30, 70), { ...FRAME, width: 230 });
  assert.deepEqual(drag({ x: 0, y: -1 }, 70, 20), {
    x: 100,
    y: 70,
    width: 200,
    height: 80,
  });
  assert.deepEqual(drag({ x: 0, y: 1 }, 70, 20), { ...FRAME, height: 120 });
});

test("角を動かすと、反対の角は動かず、写真の端で止まる（SC-22-2）", () => {
  assert.deepEqual(drag({ x: -1, y: -1 }, -999, -999), {
    x: 0,
    y: 0,
    width: 300,
    height: 150,
  });
  assert.deepEqual(drag({ x: 1, y: 1 }, 999, 999), {
    x: 100,
    y: 50,
    width: 300,
    height: 250,
  });
  assert.deepEqual(drag({ x: 1, y: -1 }, 10, 10), {
    x: 100,
    y: 60,
    width: 210,
    height: 90,
  });
  assert.deepEqual(drag({ x: -1, y: 1 }, 10, 10), {
    x: 110,
    y: 50,
    width: 190,
    height: 110,
  });
});

test("反対側を越えて動かしても裏返らず、いちばん小さい枠で止まる（SC-22-2）", () => {
  assert.deepEqual(drag({ x: -1, y: -1 }, 999, 999), {
    x: 260,
    y: 110,
    width: MIN,
    height: MIN,
  });
  assert.deepEqual(drag({ x: 1, y: 1 }, -999, -999), {
    x: 100,
    y: 50,
    width: MIN,
    height: MIN,
  });
});

test("いちばん小さい枠より細い写真でも、枠は写真の外へ出ない（SC-22-2）", () => {
  const thin = { width: 400, height: 20 };
  const frame = wholeFrame(thin);
  for (const y of [-1, 1]) {
    for (const dy of [-999, 0, 999]) {
      assert.deepEqual(drag({ x: 0, y }, 0, dy, thin, frame), frame);
    }
  }
  assert.deepEqual(drag({ x: 0, y: 0 }, 50, 50, thin, frame), frame);
});

test("回すと、枠は写真の同じ所を囲んだまま一緒に回り、4回で元に戻る（SC-22-2）", () => {
  let frame = FRAME;
  for (const turns of [0, 1, 2, 3]) {
    // 絵の向き（turnMatrix）で、初めの枠の角を移した先が、今の枠の角と重なる
    const [a, b, c, d, e, f] = turnMatrix(PHOTO, turns);
    const corners = [
      [FRAME.x, FRAME.y],
      [FRAME.x + FRAME.width, FRAME.y + FRAME.height],
    ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    assert.deepEqual(frame, {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.abs(xs[1] - xs[0]),
      height: Math.abs(ys[1] - ys[0]),
    });
    frame = turnFrame(turnedSize(PHOTO, turns), frame);
  }
  assert.deepEqual(frame, FRAME);
});

test("回した写真は、縦と横の長さが入れ替わり、置ける広さに収まる（SC-22-2）", () => {
  assert.deepEqual(turnedSize(PHOTO, 1), { width: 300, height: 400 });
  assert.deepEqual(turnedSize(PHOTO, 2), PHOTO);
  assert.equal(fitScale(PHOTO, { width: 200, height: 300 }), 0.5);
  assert.equal(fitScale(PHOTO, { width: 800, height: 150 }), 0.5);
});

test("送る写真は長い辺2,000pxまで。小さい写真は引き伸ばさない（V-50）", () => {
  assert.deepEqual(outputSize({ width: 4000, height: 3000 }, 2000), {
    width: 2000,
    height: 1500,
  });
  assert.deepEqual(outputSize({ width: 1000, height: 4096 }, 2000), {
    width: 488,
    height: 2000,
  });
  assert.deepEqual(outputSize({ width: 640.4, height: 0.2 }, 2000), {
    width: 640,
    height: 1,
  });
});
