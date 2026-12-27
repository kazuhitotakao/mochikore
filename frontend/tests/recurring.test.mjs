import assert from "node:assert/strict";
import { test } from "node:test";
import "./resolveSource.mjs";

const { isRecurringByDefault, isRecurringList, reuseWords } =
  await import("../src/features/lists/recurring.ts");

const CATEGORIES = [
  "旅行・お泊まり",
  "お出かけ",
  "買い物",
  "保育園・学校",
  "仕事・通勤",
  "趣味・スポーツ",
  "通院・入院",
  "結婚式・お葬式",
  "防災・避難",
  "イベント・行事",
  "その他",
];
const category = (name) => ({ id: 1, name });

test("くり返し使うリストかは、API が返した今の設定で決める（D-286）", () => {
  // 買い物でもオフにできる。ほかのカテゴリーでもオンにできる
  assert.equal(
    isRecurringList({ is_recurring: false, category: category("買い物") }),
    false,
  );
  for (const name of CATEGORIES) {
    assert.equal(
      isRecurringList({ is_recurring: true, category: category(name) }),
      true,
      name,
    );
    assert.equal(
      isRecurringList({ is_recurring: false, category: category(name) }),
      false,
      name,
    );
  }
});

test("API がまだ設定を返していない間は、今までどおり買い物のリストだけオン", () => {
  for (const name of CATEGORIES) {
    assert.equal(
      isRecurringList({ category: category(name) }),
      name === "買い物",
      name,
    );
  }
});

test("カテゴリーの初期設定は API-18 の値で決め、返していない間は買い物だけオン（D-286）", () => {
  assert.equal(
    isRecurringByDefault({ name: "その他", is_recurring_default: true }),
    true,
  );
  assert.equal(
    isRecurringByDefault({ name: "買い物", is_recurring_default: false }),
    false,
  );
  for (const name of CATEGORIES) {
    assert.equal(isRecurringByDefault({ name }), name === "買い物", name);
  }
});

test("買い物のリストの言葉は今までどおり（D-287）", () => {
  assert.deepEqual(reuseWords("買い物"), {
    restockHeading: "買い足し候補",
    recentHeading: "最近買ったもの",
    done: "購入済みです。",
    allDone: "選んだ商品はすべて購入済みです。",
  });
});

test("買い物以外のどのカテゴリーでも、「買う」「購入」「商品」を使わない言葉にする（D-287）", () => {
  for (const name of CATEGORIES.filter((each) => each !== "買い物")) {
    const words = reuseWords(name);
    assert.deepEqual(
      words,
      {
        restockHeading: "そろそろやること",
        recentHeading: "最近チェックしたもの",
        done: "チェック済みです。",
        allDone: "選んだ項目はすべてチェック済みです。",
      },
      name,
    );
    for (const text of Object.values(words)) {
      assert.doesNotMatch(text, /買|購入|商品/, name);
    }
  }
});

const { pressedRecurring, recurringBase, supportsRecurringSetting } =
  await import("../src/features/lists/recurring.ts");

const shopping = { name: "買い物", is_recurring_default: true };
const travel = { name: "旅行・お泊まり", is_recurring_default: false };

test("SC-06 のスイッチは、Laravel が設定を扱えるときだけ出す（D-286）", () => {
  assert.equal(supportsRecurringSetting([shopping, travel]), true);
  // 画面が先に新しくなった間（API-18 が初期設定を返さない）は出さない
  assert.equal(
    supportsRecurringSetting([{ name: "買い物" }, { name: "その他" }]),
    false,
  );
  assert.equal(supportsRecurringSetting([]), false);
});

test("押していない間の向きは、選んだ設定があればそれ、なければ選んでいるカテゴリーの初期設定（D-286）", () => {
  // 新規：カテゴリーを選ぶ前はオフ。選ぶと、そのカテゴリーの初期設定
  assert.equal(recurringBase(undefined, undefined), false);
  assert.equal(recurringBase(undefined, shopping), true);
  assert.equal(recurringBase(undefined, travel), false);

  // 編集・選んでいないリスト：カテゴリーを選び替えると向きも替わる
  const unset = {
    is_recurring: true,
    is_recurring_chosen: false,
    category: category("買い物"),
  };
  assert.equal(recurringBase(unset, shopping), true);
  assert.equal(recurringBase(unset, travel), false);

  // 編集・選んだリスト：カテゴリーを選び替えても、選んだ値を保つ
  const chosenOff = {
    is_recurring: false,
    is_recurring_chosen: true,
    category: category("買い物"),
  };
  assert.equal(recurringBase(chosenOff, shopping), false);
  assert.equal(recurringBase(chosenOff, travel), false);
  const chosenOn = {
    is_recurring: true,
    is_recurring_chosen: true,
    category: category("その他"),
  };
  assert.equal(recurringBase(chosenOn, travel), true);
  assert.equal(recurringBase(chosenOn, shopping), true);
});

test("スイッチを押して元の向きへ戻したら、選んでいないことにする（D-286）", () => {
  // 押していないときの向きがオフ：押すとオンを選ぶ。もう一度押すと、選んでいない状態へ戻る（送らない）
  assert.equal(pressedRecurring(false, false), true);
  assert.equal(pressedRecurring(true, false), null);
  // 押していないときの向きがオン（買い物）：押すとオフを選ぶ。もう一度押すと戻る
  assert.equal(pressedRecurring(true, true), false);
  assert.equal(pressedRecurring(false, true), null);
});
