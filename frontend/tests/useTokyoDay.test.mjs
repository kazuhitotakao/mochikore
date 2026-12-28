import "./resolveSource.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

const { tokyoDayKey } = await import("../src/features/lists/lastChecked.ts");
const { useTokyoDay } = await import("../src/features/lists/useTokyoDay.ts");

// サーバーが描くとき（端末が引き継ぐときも同じ値を使う）に、useTokyoDay が返す日
function Probe({ renderedDay }) {
  return useTokyoDay(renderedDay);
}
const drawnDay = (renderedDay) =>
  renderToString(createElement(Probe, { renderedDay }));

test("サーバーが描いた画面は、ページが描いた日で数える（0時をまたいで開いても・端末の時計がずれていても、「n日前」の文字と読み上げ文が食い違わない）", () => {
  // 今日とは違う日を渡しても、渡した日のまま
  assert.equal(drawnDay("2020-01-01"), "2020-01-01");
  assert.notEqual(tokyoDayKey(new Date()), "2020-01-01");
});

test("描いた日を渡さない画面（開いてから出す「選んで追加」）は、今日で数える", () => {
  const before = tokyoDayKey(new Date());
  const drawn = drawnDay(undefined);
  // 確かめている間に0時を過ぎても落ちないよう、前後のどちらかと合えばよい
  assert.ok([before, tokyoDayKey(new Date())].includes(drawn));
});
