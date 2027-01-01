import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./resolveSource.mjs";

// Node には画像を読む仕組みと canvas がないので、呼ばれ方だけを確かめる代わりを置く
let canvases = [];
let bytesOf = () => 1000;
let contextAvailable = true;
class FakeCanvas {
  constructor() {
    this.calls = [];
    canvases.push(this);
  }
  getContext() {
    if (!contextAvailable) return null;
    const { calls } = this;
    const record =
      (name) =>
      (...args) =>
        calls.push([name, ...args]);
    return {
      drawImage: (image, ...args) => calls.push(["drawImage", ...args]),
      fillRect: record("fillRect"),
      scale: record("scale"),
      translate: record("translate"),
      transform: record("transform"),
      set globalCompositeOperation(value) {
        calls.push(["composite", value]);
      },
      set fillStyle(value) {
        calls.push(["fill", value]);
      },
      imageSmoothingQuality: "low",
    };
  }
  toDataURL(type, quality) {
    this.calls.push(["toDataURL", type, quality]);
    const body = Buffer.alloc(bytesOf(quality)).toString("base64");
    return `data:${type};base64,${body}`;
  }
}
globalThis.document = { createElement: () => new FakeCanvas() };

let natural = { width: 400, height: 300 };
let readable = true;
globalThis.Image = class {
  async decode() {
    if (!readable) throw new DOMException("broken", "EncodingError");
    this.naturalWidth = natural.width;
    this.naturalHeight = natural.height;
  }
};
let openUrls = 0;
URL.createObjectURL = () => `blob:test-${(openUrls += 1)}`;
URL.revokeObjectURL = () => (openUrls -= 1);

const { PHOTO_MAX_BYTES, photoErrorMessage } =
  await import("../src/lib/photoFile.ts");
const {
  READING_MAX_BYTES,
  READING_MAX_SIDE,
  exportReadingPhoto,
  loadReadingPhoto,
  turnCrop,
} = await import("../src/features/photo-reading/readingPhoto.ts");

const file = (size = 10, type = "image/jpeg") => ({ size, type });
const reason = async (promise) => {
  try {
    await promise;
  } catch (failure) {
    return photoErrorMessage(failure);
  }
  return null;
};
const callsOf = (canvas, name) =>
  canvas.calls.filter(([call]) => call === name);

beforeEach(() => {
  canvases = [];
  bytesOf = () => 1000;
  contextAvailable = true;
  natural = { width: 400, height: 300 };
  readable = true;
  openUrls = 0;
});

test("使えない写真は、理由を出して読み込まない（V-50）", async () => {
  assert.equal(
    await reason(loadReadingPhoto(file(10, "application/pdf"))),
    "写真の画像を選んでください。",
  );
  assert.equal(
    await reason(loadReadingPhoto(file(PHOTO_MAX_BYTES + 1))),
    "20MBまでの写真を選んでください。",
  );
  assert.equal(await reason(loadReadingPhoto(file(PHOTO_MAX_BYTES))), null);
  const unreadable =
    "この写真は読み込めませんでした。別の写真を選んでください。";
  readable = false;
  assert.equal(await reason(loadReadingPhoto(file())), unreadable);
  readable = true;
  natural = { width: 0, height: 0 };
  assert.equal(await reason(loadReadingPhoto(file())), unreadable);
  natural = { width: 400, height: 300 };
  contextAvailable = false;
  assert.equal(await reason(loadReadingPhoto(file())), unreadable);
  // 失敗しても、読み込みに使った URL を残さない
  assert.equal(openUrls, 0);
});

test("読み込んだ写真は長い辺4,096pxまでに縮め、枠は写真全体から始める（SC-22-2）", async () => {
  const small = await loadReadingPhoto(file());
  assert.deepEqual(
    [small.photo.width, small.photo.height, small.turns],
    [400, 300, 0],
  );
  assert.deepEqual(small.frame, { x: 0, y: 0, width: 400, height: 300 });

  natural = { width: 8192, height: 6144 };
  const large = await loadReadingPhoto(file());
  assert.deepEqual([large.photo.width, large.photo.height], [4096, 3072]);
  assert.deepEqual(large.frame, { x: 0, y: 0, width: 4096, height: 3072 });
  assert.equal(openUrls, 0);
});

test("透明な部分は白い紙として扱う（写真を描いた後ろへ白を敷く。D-306）", async () => {
  const { photo } = await loadReadingPhoto(file(10, "image/png"));
  assert.deepEqual(photo.calls, [
    ["drawImage", 0, 0, 400, 300],
    ["composite", "destination-over"],
    ["fill", "white"],
    ["fillRect", 0, 0, 400, 300],
  ]);
});

test("枠の中だけを、長い辺2,000pxまでのJPEGにする（V-50）", async () => {
  natural = { width: 4000, height: 3000 };
  const crop = await loadReadingPhoto(file());
  const { src, ...size } = exportReadingPhoto({
    ...crop,
    frame: { x: 500, y: 1000, width: 3200, height: 1600 },
  });
  assert.ok(src.startsWith("data:image/jpeg;base64,"));
  // 確認画面で同じ形に出せるよう、送った写真の大きさも返す
  assert.deepEqual(size, { width: READING_MAX_SIDE, height: 1000 });
  const sent = canvases.at(-1);
  assert.deepEqual([sent.width, sent.height], [READING_MAX_SIDE, 1000]);
  assert.deepEqual(callsOf(sent, "scale"), [["scale", 0.625, 0.625]]);
  assert.deepEqual(callsOf(sent, "translate"), [["translate", -500, -1000]]);
});

test("回した写真は、向きと枠をそろえて送る（SC-22-2）", async () => {
  const crop = await loadReadingPhoto(file());
  const turned = turnCrop({
    ...crop,
    frame: { x: 0, y: 0, width: 100, height: 300 },
  });
  assert.equal(turned.turns, 1);
  assert.deepEqual(turned.frame, { x: 0, y: 0, width: 300, height: 100 });
  exportReadingPhoto(turned);
  const sent = canvases.at(-1);
  assert.deepEqual([sent.width, sent.height], [300, 100]);
  assert.deepEqual(callsOf(sent, "transform"), [
    ["transform", 0, 1, -1, 0, 300, 0],
  ]);

  let back = turned;
  for (let i = 0; i < 3; i += 1) back = turnCrop(back);
  assert.equal(back.turns, 0);
  assert.deepEqual(back.frame, { x: 0, y: 0, width: 100, height: 300 });
});

test("2.5MBに収まるまで画質を下げ、収まらなければ理由を出す（V-50）", async () => {
  const crop = await loadReadingPhoto(file());
  // ちょうど2.5MBは送れる
  bytesOf = (quality) =>
    quality > 0.6 ? READING_MAX_BYTES + 1 : READING_MAX_BYTES;
  exportReadingPhoto(crop);
  assert.deepEqual(
    callsOf(canvases.at(-1), "toDataURL").map(([, , quality]) => quality),
    [0.86, 0.76, 0.66, 0.56],
  );

  bytesOf = () => READING_MAX_BYTES + 1;
  assert.throws(() => exportReadingPhoto(crop), {
    message: "写真を作れませんでした。別の写真を選んでください。",
  });

  contextAvailable = false;
  assert.throws(() => exportReadingPhoto(crop), {
    message: "写真を作れませんでした。もう一度お試しください。",
  });
});
