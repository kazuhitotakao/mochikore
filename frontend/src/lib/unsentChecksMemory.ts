"use client";

import { readStored, writeStored } from "./deviceMemory";

// D-303（利用者の指示）：まだ送っていないチェックを、この端末のブラウザにも覚える。アプリを閉じても、次に開いたときに送れるように。
// 覚えるのは番号・付けたか外したか・日時だけで、リスト・項目・人の名前は入れない。
// 残す・送る・手放す決まりは features/lists/unsentChecks.ts にあり、ここは端末への読み書きだけを持つ

export const UNSENT_CHECKS_KEY = "mochikore:unsent-checks";

// 押してからこの時間を過ぎたら、開き直しても送らない。何日もたってから届いた古いチェックが、
// その後の家族の変更を上書きしないように
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** 端末に覚えた、まだ送っていないチェック1件 */
export type StoredUnsentCheck = {
  list_id: number;
  // group は空のグループのチェック（API-42）
  kind: "item" | "group";
  id: number;
  // 送る状態（最後に押した状態）
  wanted: boolean;
  // 押す前の状態
  was_checked: boolean;
  // 画面に出している前回のチェックの日時
  shown_checked_at: string | null;
  // 最後に押した時刻（端末の時刻、ミリ秒）
  pressed_at: number;
};

function isStoredCheck(value: unknown): value is StoredUnsentCheck {
  if (typeof value !== "object" || value === null) return false;
  const check = value as Partial<Record<keyof StoredUnsentCheck, unknown>>;
  return (
    Number.isInteger(check.list_id) &&
    (check.kind === "item" || check.kind === "group") &&
    Number.isInteger(check.id) &&
    typeof check.wanted === "boolean" &&
    typeof check.was_checked === "boolean" &&
    (check.shown_checked_at === null ||
      typeof check.shown_checked_at === "string") &&
    typeof check.pressed_at === "number"
  );
}

function isSame(
  a: Pick<StoredUnsentCheck, "list_id" | "kind" | "id">,
  b: Pick<StoredUnsentCheck, "list_id" | "kind" | "id">,
): boolean {
  return a.list_id === b.list_id && a.kind === b.kind && a.id === b.id;
}

/** 覚えたチェックを、押した順に返す。読めない内容は、ないものとして扱う */
export function storedUnsentChecks(): StoredUnsentCheck[] {
  const raw = readStored(UNSENT_CHECKS_KEY);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isStoredCheck) : [];
  } catch {
    return [];
  }
}

// ログイン・ログアウトの区切りで忘れた後は、ページを移るまでに失敗した保存があっても、もう覚えない
let forgotten = false;

function write(checks: StoredUnsentCheck[]): void {
  if (forgotten) return;
  writeStored(
    UNSENT_CHECKS_KEY,
    checks.length === 0 ? null : JSON.stringify(checks),
  );
}

/**
 * チェックを端末に覚える。同じ項目の分があれば、並ぶ順（押した順）と押す前の状態を残して、送る状態だけを替える。
 * 描いたときの値ではなく今覚えている値へ足すので、別のタブが書いた分を消さない
 */
export function storeUnsentChecks(checks: readonly StoredUnsentCheck[]): void {
  if (checks.length === 0) return;
  const stored = storedUnsentChecks();
  for (const check of checks) {
    const index = stored.findIndex((existing) => isSame(existing, check));
    if (index === -1) stored.push(check);
    else {
      stored[index] = { ...check, was_checked: stored[index].was_checked };
    }
  }
  write(stored);
}

/** 当てはまるチェックを、端末から消す */
export function removeStoredUnsentChecks(
  matches: (check: StoredUnsentCheck) => boolean,
): void {
  const stored = storedUnsentChecks();
  const kept = stored.filter((check) => !matches(check));
  if (kept.length !== stored.length) write(kept);
}

/** 開き直したときに送るチェックを返す。押してから24時間を過ぎた分は、端末からも消す */
export function takeStoredUnsentChecks(now: number): StoredUnsentCheck[] {
  removeStoredUnsentChecks((check) => now - check.pressed_at > MAX_AGE_MS);
  return storedUnsentChecks();
}

/** ログイン・ログアウト・会員登録・退会の区切りで忘れる（lib/reloadTo）。このページではもう覚えない */
export function forgetUnsentChecks(): void {
  forgotten = true;
  writeStored(UNSENT_CHECKS_KEY, null);
}
