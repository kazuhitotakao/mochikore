import { clientApi } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  UNSENT_CHECKS_KEY,
  removeStoredUnsentChecks,
  storeUnsentChecks,
  storedUnsentChecks,
  takeStoredUnsentChecks,
  type StoredUnsentCheck,
} from "@/lib/unsentChecksMemory";
import type { PackingListDetail, PackingListItem } from "@/types/api";
import { checkedLocally, restoreCheck } from "./checkRecord";
import { enqueueItemSave } from "./itemSaveQueue";
import { rememberSavedCheck } from "./savedChecks";

// D-302（利用者が案から選んだ）：通信できないときに付けた・外したチェックを画面に残し、通信が戻ったら送る。
// SC-07・SC-20 の項目のチェック（API-11。見出しからまとめて付けた分も1件ずつ）と、空のグループのチェック（API-42）。
// 画面を離れても送り続けるよう、画面の部品ではなくここに持つ。
// D-303（利用者の指示）：アプリを閉じても次に開いたときに送れるよう、端末にも覚える（lib/unsentChecksMemory。名前は入れない）。
// 読み込んだ直後に restoreUnsentChecks で戻し、送れた・手放したら端末からも消す。ログイン・ログアウトの区切りでは忘れる（lib/reloadTo）。
// 追加（D-149）・名前とメモの編集（D-150）・削除は今までどおりで、ここには持たない

/** チェックの保存で返事を待つ時間。過ぎたら通信できないとみなす（電波が弱いと、返事が来ないまま待ち続けるため） */
export const CHECK_SAVE_TIMEOUT_MS = 10_000;
// 送り直すまでの時間。続けて送れなかったら間を空ける（最後の値をくり返す）
const RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 30_000];
// つながらない・返事が来ない（0）、窓口が Laravel へつながらない（502、D-76）、配信元が混んでいる・時間切れ（503・504）。
// どれも入力のせいではなく、待てば送れるもの。500 や入力の誤り（4xx）は今までどおり、押す前に戻して理由を出す
const CONNECTION_FAILURE_STATUSES = [0, 502, 503, 504];

/** まだ送っていないチェック1件 */
export type UnsentCheck = {
  // group は空のグループのチェック（API-42）
  kind: "item" | "group";
  id: number;
  // 送る状態（最後に押した状態）
  wanted: boolean;
  // Laravel にあるはずの状態（押す前の状態）
  wasChecked: boolean;
  // 項目の、押す前の内容。画面の前回のチェック・チェックした人を戻すのに使う。グループは null。
  // D-303：端末から戻したばかりの項目も null（名前などは覚えていない）で、リストの内容を読んだときに入れる（reconcileUnsentChecks）
  before: PackingListItem | null;
  // 画面に出している前回のチェックの日時（付けたなら端末の時刻）。送れたら Laravel の日時との組を覚える（D-280）
  shownCheckedAt: string | null;
  // 一度でも送ろうとしたか。返事のなかった通信は Laravel に届いたかもしれないので、
  // 元の状態へ押し直しても手放さず、最後の状態を送る（同じ状態を送っても Laravel は何も変えない）
  attempted: boolean;
  // D-303：前に開いたときに押して、端末から戻したチェックか
  restored?: boolean;
};

/** 送った結果を受け取る画面 */
export type UnsentResultWatcher = {
  // 送れた。saved は Laravel が返した項目（グループは null）
  onSent: (check: UnsentCheck, saved: PackingListItem | null) => void;
  // 通信の失敗のほかの理由で保存できなかった。画面は押す前に戻して理由を出す（404・401 も含む）
  onRefused: (check: UnsentCheck, failure: unknown) => void;
};

/** 送れたチェック1件。saved は Laravel が返した項目（グループは null） */
export type SentCheck = {
  listId: number;
  check: UnsentCheck;
  saved: PackingListItem | null;
};

type ListState = {
  // 押した順（Map は入れた順に並ぶ）
  checks: Map<string, UnsentCheck>;
  countWatchers: Set<() => void>;
  resultWatchers: Set<UnsentResultWatcher>;
  // 画面を開いていない間に断られたチェック。次に開いたときに戻して、理由を出す
  refusals: { check: UnsentCheck; failure: unknown }[];
  // 送る順番を待っている・送っている途中か
  flushing: boolean;
};

const lists = new Map<number, ListState>();
let retryStep = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
// 最後に送れなかった時刻。直後に押されたチェックは、待たずに送っても送れないので、次の送り直しに任せる
let lastFailedAt = Number.NEGATIVE_INFINITY;
let listening = false;

function stateOf(listId: number): ListState {
  let state = lists.get(listId);
  if (!state) {
    state = {
      checks: new Map(),
      countWatchers: new Set(),
      resultWatchers: new Set(),
      refusals: [],
      flushing: false,
    };
    lists.set(listId, state);
  }
  return state;
}

function keyOf(kind: UnsentCheck["kind"], id: number): string {
  return `${kind}-${id}`;
}

function publish(state: ListState): void {
  for (const onChange of state.countWatchers) onChange();
}

// 残したチェックを手放す。端末に覚えた分も消す
function release(listId: number, state: ListState, keys: string[]): void {
  if (keys.length === 0) return;
  const released = new Set(keys);
  for (const key of released) state.checks.delete(key);
  removeStoredUnsentChecks(
    (stored) =>
      stored.list_id === listId && released.has(keyOf(stored.kind, stored.id)),
  );
  publish(state);
}

function toStored(
  listId: number,
  check: Pick<
    UnsentCheck,
    "kind" | "id" | "wanted" | "wasChecked" | "shownCheckedAt"
  >,
  pressedAt: number,
): StoredUnsentCheck {
  return {
    list_id: listId,
    kind: check.kind,
    id: check.id,
    wanted: check.wanted,
    was_checked: check.wasChecked,
    shown_checked_at: check.shownCheckedAt,
    pressed_at: pressedAt,
  };
}

/** 待てば送れる失敗か（つながらない・返事が来ない・窓口や配信元の一時的な失敗） */
export function isConnectionFailure(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    CONNECTION_FAILURE_STATUSES.includes(error.status)
  );
}

function isAuthFailure(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.code === "email_not_verified")
  );
}

/** このリストに、まだ送っていないチェックがあるか。あれば、新しいチェックもその後ろに並べる（押した順に送る） */
export function hasUnsentChecks(listId: number): boolean {
  return unsentCheckCount(listId) > 0;
}

/** このリストの、まだ送っていないチェックの数 */
export function unsentCheckCount(listId: number): number {
  return lists.get(listId)?.checks.size ?? 0;
}

/** 項目・空のグループの、まだ送っていないチェック。なければ undefined */
export function unsentCheckOf(
  listId: number,
  kind: UnsentCheck["kind"],
  id: number,
): UnsentCheck | undefined {
  return lists.get(listId)?.checks.get(keyOf(kind, id));
}

/**
 * チェックを、送らずに残す。同じ項目のチェックがすでに残っていれば、送る状態だけを替える
 * （押す前の状態と並ぶ順は、先に残したものを使う）。戻り値は、残した内容（送るものがなくなって手放したときも返す）。
 * attempted が true なら、今送れなかったチェック。false なら、先に残したチェックの後ろに並べただけなので、
 * 待たずに送ってみる（通信が戻っているかもしれない）。送れなかった直後だけは、次の送り直しに任せる
 * （電波が弱いときに、返事を待つ通信を続けて送らない）
 */
export function holdUnsentCheck(
  listId: number,
  check: UnsentCheck,
): UnsentCheck {
  const state = stateOf(listId);
  const key = keyOf(check.kind, check.id);
  let held = state.checks.get(key);
  if (held) {
    held.wanted = check.wanted;
    held.shownCheckedAt = check.shownCheckedAt;
    held.attempted ||= check.attempted;
  } else {
    held = { ...check };
    state.checks.set(key, held);
  }
  if (!held.attempted && held.wanted === held.wasChecked) {
    // 元の状態へ押し直していて、一度も送ろうとしていなければ、送るものがない
    release(listId, state, [key]);
  } else {
    storeUnsentChecks([toStored(listId, held, Date.now())]);
    publish(state);
  }
  if (check.attempted) lastFailedAt = Date.now();
  if (Date.now() - lastFailedAt < RETRY_DELAYS_MS[0]) scheduleRetry();
  else flushUnsentChecks(listId);
  return held;
}

/**
 * 残したチェックを、送らずに手放す（Laravel の状態が、ほかの操作で決まったとき）。
 * kind と ids を省くと、このリストの全部
 */
export function dropUnsentChecks(
  listId: number,
  kind?: UnsentCheck["kind"],
  ids?: readonly number[],
): void {
  const state = lists.get(listId);
  if (!state || state.checks.size === 0) return;
  release(
    listId,
    state,
    kind === undefined || ids === undefined
      ? [...state.checks.keys()]
      : ids.map((id) => keyOf(kind, id)),
  );
}

/**
 * D-303：押したばかりのチェックを、送る前に端末へ覚える。電波が弱く、返事を待つ間にアプリを閉じても、次に開いたときに送れるように。
 * 戻り値は押した時刻。返事が来たら、この時刻を forgetPressedChecks へ渡す
 */
export function rememberPressedChecks(
  listId: number,
  checks: readonly Pick<
    UnsentCheck,
    "kind" | "id" | "wanted" | "wasChecked" | "shownCheckedAt"
  >[],
): number {
  const pressedAt = Date.now();
  storeUnsentChecks(checks.map((check) => toStored(listId, check, pressedAt)));
  return pressedAt;
}

/**
 * D-303：押したばかりのチェックの返事が来た（送るのをやめたときも）。端末から消す。
 * その後に押し直した分（pressedAt より後）と、通信できずに残した分は消さない
 */
export function forgetPressedChecks(
  listId: number,
  kind: UnsentCheck["kind"],
  ids: readonly number[],
  pressedAt: number,
): void {
  removeStoredUnsentChecks(
    (stored) =>
      stored.list_id === listId &&
      stored.kind === kind &&
      ids.includes(stored.id) &&
      stored.pressed_at <= pressedAt &&
      unsentCheckOf(listId, kind, stored.id) === undefined,
  );
}

/**
 * 読み直した内容（Laravel の今の状態）に、残したチェックを合わせる。
 * ほかのメンバーが消した項目・グループのチェックは送らない。そのほかは、押す前の状態を今の内容に替えるだけで、手放さない：
 * ほかのメンバーが同じ状態にしていても、その後でまた変えるかもしれないので、後から届く自分のチェックとして送る
 * （届いたときに同じ状態なら、Laravel は記録（日時・チェックした人）を変えない）
 */
export function reconcileUnsentChecks(
  listId: number,
  { items, groups }: Pick<PackingListDetail, "items" | "groups">,
): void {
  const state = lists.get(listId);
  if (!state || state.checks.size === 0) return;
  const gone: string[] = [];
  for (const [key, check] of state.checks) {
    if (check.kind === "item") {
      const latest = items.find((item) => item.id === check.id);
      if (!latest) {
        gone.push(key);
        continue;
      }
      check.before = latest;
      check.wasChecked = latest.is_checked;
    } else {
      const latest = groups.find((group) => group.id === check.id);
      // D-106：項目が入ったグループは、空のときのチェックが外れている（隠した項目だけなら空のまま、D-250）
      const filled = items.some(
        (item) => item.group_id === check.id && !item.is_hidden,
      );
      if (!latest || filled) {
        gone.push(key);
        continue;
      }
      check.wasChecked = latest.is_checked;
    }
  }
  release(listId, state, gone);
}

/**
 * D-304：端末に覚えた内容から画面を始めるとき（通信できないとき）、端末から戻したチェックに押す前の内容を入れる。
 * 覚えた内容は古いことがあるので、そこに項目がなくても手放さない（通信が戻って読み直したときに決める）
 */
export function fillRestoredChecks(
  listId: number,
  { items }: Pick<PackingListDetail, "items">,
): void {
  for (const check of lists.get(listId)?.checks.values() ?? []) {
    if (check.kind !== "item" || check.before) continue;
    const before = items.find((item) => item.id === check.id);
    if (!before) continue;
    check.before = before;
    check.wasChecked = before.is_checked;
  }
}

// 残したチェックを重ねた項目。元の状態へ押し直していたら、前回のチェックも押す前のまま出す
function shownItem(item: PackingListItem, check: UnsentCheck): PackingListItem {
  if (item.is_checked === check.wanted) return item;
  if (check.before && check.before.is_checked === check.wanted) {
    return restoreCheck(item, check.before);
  }
  // D-245：記録を変えずに付け直したチェックは、そのまま出す
  if (check.wanted && check.shownCheckedAt === item.last_checked_at) {
    return { ...item, is_checked: true };
  }
  return checkedLocally(item, check.wanted, check.shownCheckedAt ?? undefined);
}

/** リストの内容に、残したチェックを重ねて返す（画面に出す内容）。残していなければ、同じものを返す */
export function withUnsentChecks<
  T extends Pick<PackingListDetail, "items" | "groups">,
>(listId: number, contents: T): T {
  const checks = lists.get(listId)?.checks;
  if (!checks || checks.size === 0) return contents;
  return {
    ...contents,
    items: contents.items.map((item) => {
      const check = checks.get(keyOf("item", item.id));
      return check ? shownItem(item, check) : item;
    }),
    groups: contents.groups.map((group) => {
      const check = checks.get(keyOf("group", group.id));
      return check && group.is_checked !== check.wanted
        ? { ...group, is_checked: check.wanted }
        : group;
    }),
  };
}

/** 残したチェックの数が変わったら呼ぶ。戻り値を呼ぶと登録を外す */
export function subscribeUnsentChecks(
  listId: number,
  onChange: () => void,
): () => void {
  const state = stateOf(listId);
  state.countWatchers.add(onChange);
  return () => {
    state.countWatchers.delete(onChange);
  };
}

/**
 * 送った結果を受け取る。画面を開いていない間に断られたチェックがあれば、登録したときに渡す。
 * 戻り値を呼ぶと登録を外す
 */
export function watchUnsentResults(
  listId: number,
  watcher: UnsentResultWatcher,
): () => void {
  const state = stateOf(listId);
  state.resultWatchers.add(watcher);
  for (const { check, failure } of state.refusals.splice(0)) {
    watcher.onRefused(check, failure);
  }
  return () => {
    state.resultWatchers.delete(watcher);
  };
}

/**
 * 残したチェックを、今送ってみる（listId を省くと、どのリストの分も）。チェック・編集・削除と同じ順番に並べるので
 * （itemSaveQueue）、waitForItemSaves で終わるのを待てる。送っている途中なら何もしない
 */
export function flushUnsentChecks(listId?: number): void {
  for (const [id, state] of lists) {
    if (listId !== undefined && id !== listId) continue;
    if (state.checks.size === 0 || state.flushing) continue;
    state.flushing = true;
    enqueueItemSave(id, () => flushList(id, state));
  }
}

function send(
  check: UnsentCheck,
  wanted: boolean,
): Promise<PackingListItem | null> {
  // D-36：利用者が付けたチェックなので、後から送っても今までのチェックと同じくログインの期限を延ばす
  const options = {
    method: "PATCH",
    body: { is_checked: wanted },
    timeoutMs: CHECK_SAVE_TIMEOUT_MS,
  } as const;
  return check.kind === "item"
    ? clientApi<PackingListItem>(`/items/${check.id}`, options)
    : clientApi<void>(`/groups/${check.id}/check`, options).then(() => null);
}

// 押した順に1件ずつ送る。通信できなかったら、そこで止めて残りは次に回す
async function flushList(listId: number, state: ListState): Promise<void> {
  let reachable = true;
  const sentUnseen: SentCheck[] = [];
  try {
    for (;;) {
      const next = state.checks.entries().next();
      if (next.done) break;
      const [key, check] = next.value;
      const sent = check.wanted;
      check.attempted = true;
      let saved: PackingListItem | null;
      try {
        saved = await send(check, sent);
      } catch (failure) {
        if (isConnectionFailure(failure)) {
          reachable = false;
          lastFailedAt = Date.now();
          break;
        }
        if (isAuthFailure(failure)) {
          // ログイン・メール認証が要る。どのリストのチェックも送れないので手放し、開いている画面から案内する
          for (const [otherId, other] of lists) {
            release(otherId, other, [...other.checks.keys()]);
          }
          for (const watcher of state.resultWatchers) {
            watcher.onRefused(check, failure);
          }
          break;
        }
        // 送っている間に手放していたら（チェックを全部外したなど）、結果は使わない
        if (state.checks.get(key) !== check) continue;
        release(listId, state, [key]);
        if (state.resultWatchers.size === 0) {
          state.refusals.push({ check, failure });
        }
        for (const watcher of state.resultWatchers) {
          watcher.onRefused(check, failure);
        }
        continue;
      }
      if (state.checks.get(key) !== check) continue;
      if (check.wanted !== sent) {
        // 送っている間に押し直した。届いた状態を押す前の状態にして、最後の状態を送り直す
        check.wasChecked = sent;
        if (saved) check.before = saved;
        continue;
      }
      release(listId, state, [key]);
      if (saved?.is_checked) {
        rememberSavedCheck(
          check.id,
          check.shownCheckedAt,
          saved.last_checked_at,
        );
      }
      if (state.resultWatchers.size === 0) {
        sentUnseen.push({ listId, check, saved });
      }
      for (const watcher of state.resultWatchers) watcher.onSent(check, saved);
    }
  } finally {
    state.flushing = false;
    if (sentUnseen.length > 0) onSentUnseen?.(sentUnseen);
    if (reachable) retryStep = 0;
    scheduleRetry();
  }
}

function hasAnyUnsentChecks(): boolean {
  for (const state of lists.values()) if (state.checks.size > 0) return true;
  return false;
}

// 残したチェックがある間、間を空けて送り直す。次の予約は、送り終わったとき（flushList の最後）に行う
function scheduleRetry(): void {
  if (retryTimer !== null) return;
  if (!hasAnyUnsentChecks()) {
    retryStep = 0;
    return;
  }
  listenForConnection();
  const delay =
    RETRY_DELAYS_MS[Math.min(retryStep, RETRY_DELAYS_MS.length - 1)];
  retryStep += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    // 待っている間に送れた・手放したら、次の失敗はまた短い間から始める
    if (hasAnyUnsentChecks()) flushUnsentChecks();
    else retryStep = 0;
  }, delay);
}

// 電波が戻ったとき・ほかのアプリから戻ったときは、待たずに送る
function listenForConnection(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("online", () => {
    retryStep = 0;
    flushUnsentChecks();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") flushUnsentChecks();
  });
}

let restored = false;
// そのリストの画面が受け取れないうちに送れたチェックを受け取るもの
let onSentUnseen: ((sent: SentCheck[]) => void) | null = null;

/**
 * D-303：前に開いたときに送れなかったチェックを、端末から戻す。ページを読み込んだ後の最初の1回だけで、2回目からは何もしない。
 * サーバーが描いた内容を引き継ぐ間（hydration）は呼ばない（食い違うため）。描いた後に呼ぶ
 */
export function restoreUnsentChecks(): void {
  if (restored || typeof window === "undefined") return;
  restored = true;
  for (const stored of takeStoredUnsentChecks(Date.now())) {
    const state = stateOf(stored.list_id);
    const key = keyOf(stored.kind, stored.id);
    if (state.checks.has(key)) continue;
    state.checks.set(key, {
      kind: stored.kind,
      id: stored.id,
      wanted: stored.wanted,
      wasChecked: stored.was_checked,
      before: null,
      shownCheckedAt: stored.shown_checked_at,
      // 閉じる前に送ろうとしていたかもしれない（Laravel に届いたか分からない）
      attempted: true,
      restored: true,
    });
  }
  for (const state of lists.values()) if (state.checks.size > 0) publish(state);
}

/**
 * D-303：開き直した直後に、端末に覚えたチェックを戻して送り始める（components/UnsentChecksSync。どの画面から開いても）。
 * onSent は、そのリストの画面がまだ動き出していない・開いていないうちに送れたときに、送れた分をまとめて渡す
 * （サーバーが描いた内容・端末に覚えた内容は送る前のものなので、呼び出し側で合わせる）。戻り値を呼ぶとやめる
 */
export function startUnsentChecks(
  onSent: (sent: SentCheck[]) => void,
): () => void {
  onSentUnseen = onSent;
  restoreUnsentChecks();
  flushUnsentChecks();
  window.addEventListener("storage", followOtherTab);
  return () => {
    onSentUnseen = null;
    window.removeEventListener("storage", followOtherTab);
  };
}

// 別のタブで送れた・手放した分は、このタブでも送らない。押し直していたら、その状態を送る。
// 別のタブで新しく残した分は、そのタブが送る
function followOtherTab(event: StorageEvent): void {
  if (event.key !== null && event.key !== UNSENT_CHECKS_KEY) return;
  const stored = new Map(
    storedUnsentChecks().map((check) => [
      `${check.list_id}-${keyOf(check.kind, check.id)}`,
      check,
    ]),
  );
  for (const [listId, state] of lists) {
    let changed = false;
    for (const [key, check] of state.checks) {
      const latest = stored.get(`${listId}-${key}`);
      if (!latest) {
        state.checks.delete(key);
        changed = true;
      } else if (check.wanted !== latest.wanted) {
        check.wanted = latest.wanted;
        check.shownCheckedAt = latest.shown_checked_at;
      }
    }
    if (changed) publish(state);
  }
}
