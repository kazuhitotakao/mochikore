// 一時的な確認用（2026-11-30、D-134）。原因が分かったら、このファイルと呼び出し（keepAboveKeyboard.ts・AddItemRow.tsx）を消す。
// iPhone の実機で「Enter で続けて足すと次の追加欄が隠れる」「どこまでも下へスクロールできる」が、Chrome のまねでは
// 再現できず、見立ての直しが2回外れた。実機の数値（画面の位置・キーボードの高さ・動かした結果）を画面に出して写してもらう。
// 追加欄に KEYBOARD_DEBUG_WORD を入れて Enter すると出す・消す。ふだんは何もしない（この端末のこのタブにだけ覚える）。

// 数字にする（英字は iPhone の自動修正で別の語に直されることがある）
export const KEYBOARD_DEBUG_WORD = "112233";
// 写してもらった記録が、どのコードのものかを見分ける印
const VERSION = "dbg2";
const STORAGE_KEY = "mochikore:kbdebug";
const MAX_LINES = 600;
// 画面をふさがないよう、出すのは最後の2行だけにする（全部は「コピー」で渡す）
const SHOWN_LINES = 2;
// 見えている範囲の下端から、何px上に線を引くか（キーボードの上のバーにどこまで隠れるかを見る）
const RULER_PX = [0, 20, 40, 60, 80, 100];

type Value = string | number | boolean | null | undefined;

let enabled: boolean | null = null;
let startedAt = 0;
const lines: string[] = [];
let box: HTMLDivElement | null = null;
let logView: HTMLDivElement | null = null;
let rulers: HTMLDivElement[] = [];
let cleanup: (() => void) | null = null;
let lastScrollLog = 0;

function readFlag(): boolean {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeFlag(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(STORAGE_KEY, "1");
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 覚えられなくても、ページを開いている間は動く
  }
}

export function keyboardDebugEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if (enabled === null) {
    enabled = readFlag();
    if (enabled) start();
  }
  return enabled;
}

/** 追加欄に入れた文字が合言葉なら、確認用の表示を出す・消す。合言葉だったら true（持ち物としては足さない） */
export function toggleKeyboardDebugByWord(name: string): boolean {
  if (name.trim() !== KEYBOARD_DEBUG_WORD) return false;
  const on = !keyboardDebugEnabled();
  enabled = on;
  writeFlag(on);
  if (on) start();
  else stop();
  return true;
}

const round = (value: number) => Math.round(value);

// 今の画面の位置。sY=scrollY oT/pT/vH=見えている範囲の offsetTop・pageTop・height iH=innerHeight
// cH=clientHeight dH=ページ全体の高さ pad=body の下の余白 mB=main の下端 fB=カーソルのある欄の下端
// gap=欄の下端から見えている範囲の下端まで（負なら隠れている）
function snapshot(): string {
  const viewport = window.visualViewport;
  const active = document.activeElement;
  const rect =
    active instanceof HTMLElement && active !== document.body
      ? active.getBoundingClientRect()
      : null;
  const parts = [
    `sY${round(window.scrollY)}`,
    viewport
      ? `oT${round(viewport.offsetTop)} pT${round(viewport.pageTop)} vH${round(viewport.height)}`
      : "vv-",
    `iH${window.innerHeight}`,
    `cH${document.documentElement.clientHeight}`,
    `dH${document.documentElement.scrollHeight}`,
    `pad${parseInt(document.body.style.paddingBottom, 10) || 0}`,
  ];
  const main = document.querySelector("main");
  if (main) parts.push(`mB${round(main.getBoundingClientRect().bottom)}`);
  if (rect && viewport) {
    parts.push(
      `fB${round(rect.bottom)} gap${round(viewport.offsetTop + viewport.height - rect.bottom)}`,
    );
  }
  return parts.join(" ");
}

/** 確認用の記録を1行足す（出していないときは何もしない） */
export function debugLog(label: string, extra?: Record<string, Value>) {
  if (!keyboardDebugEnabled()) return;
  const time = round(performance.now() - startedAt);
  const more = extra
    ? " " +
      Object.entries(extra)
        .map(([key, value]) =>
          typeof value === "number"
            ? `${key}${round(value)}`
            : `${key}=${value}`,
        )
        .join(" ")
    : "";
  lines.push(`${time} ${label}${more} | ${snapshot()}`);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  render();
}

function header(): string {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return [
    `もちこれ ${VERSION}`,
    navigator.userAgent,
    `standalone=${standalone} screen=${window.screen.width}x${window.screen.height} dpr=${window.devicePixelRatio}`,
    `gesture=${"GestureEvent" in window} coarse=${window.matchMedia("(pointer: coarse)").matches}`,
  ].join("\n");
}

function render() {
  if (!logView) return;
  logView.textContent = lines.slice(-SHOWN_LINES).join("\n");
  place();
}

// 表示は「見えている範囲」の上端に置き、線は下端から数える。position: fixed は画面全体（layout viewport）が基準なので、
// 見えている範囲のずれ（offsetTop）の分だけ動かす
function place() {
  const viewport = window.visualViewport;
  if (!box || !viewport) return;
  box.style.top = `${viewport.offsetTop}px`;
  const bottom = viewport.offsetTop + viewport.height;
  rulers.forEach((ruler, index) => {
    ruler.style.top = `${bottom - RULER_PX[index] - 1}px`;
  });
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.style.cssText =
    "pointer-events:auto;min-height:32px;padding:0 10px;border:1px solid #9f9;border-radius:6px;background:#000;color:#9f9;font:12px sans-serif";
  element.addEventListener("click", onClick);
  return element;
}

async function copyAll(status: HTMLSpanElement) {
  const text = `${header()}\n${lines.join("\n")}`;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = `コピーしました（${lines.length}行）`;
  } catch {
    // コピーできないときは、文字を選べる欄に出す（長押しで「すべて選択」→「コピー」）
    const area = document.createElement("textarea");
    area.readOnly = true;
    area.value = text;
    area.style.cssText =
      "position:fixed;inset:40px 8px 8px 8px;z-index:100000;font:10px monospace;background:#fff;color:#000";
    area.addEventListener("blur", () => area.remove());
    document.body.append(area);
    area.focus();
    area.select();
    status.textContent = "長押しで全部選んでコピーしてください";
  }
}

function start() {
  if (box) return;
  startedAt = performance.now();
  box = document.createElement("div");
  box.style.cssText =
    "position:fixed;left:0;right:0;top:0;z-index:99999;pointer-events:none;background:rgba(0,0,0,.82);color:#9f9;font:9px/1.25 ui-monospace,Menlo,monospace;padding:4px 6px";
  const bar = document.createElement("div");
  bar.style.cssText =
    "display:flex;gap:6px;align-items:center;margin-bottom:3px";
  const status = document.createElement("span");
  status.style.cssText = "font:11px sans-serif;color:#fff";
  status.textContent = `確認用 ${VERSION}`;
  bar.append(
    button("コピー", () => void copyAll(status)),
    button("消す", () => {
      lines.length = 0;
      render();
    }),
    status,
  );
  logView = document.createElement("div");
  logView.style.cssText = "white-space:pre-wrap;word-break:break-all";
  box.append(bar, logView);
  document.body.append(box);
  rulers = RULER_PX.map((px) => {
    const ruler = document.createElement("div");
    ruler.style.cssText = `position:fixed;left:0;right:0;height:1px;z-index:99998;pointer-events:none;background:${px === 0 ? "#f00" : "#fc0"}`;
    const label = document.createElement("span");
    label.textContent = String(px);
    label.style.cssText = `position:absolute;left:50%;bottom:0;transform:translateX(-50%);padding:0 4px;font:bold 10px sans-serif;color:#000;background:${px === 0 ? "#f66" : "#fc0"}`;
    ruler.append(label);
    document.body.append(ruler);
    return ruler;
  });

  const viewport = window.visualViewport;
  const onResize = () => debugLog("vvresize");
  // スクロールの知らせは多いので、0.2秒に1行だけ残す
  const onScroll = (event: Event) => {
    place();
    const now = performance.now();
    if (now - lastScrollLog < 200) return;
    lastScrollLog = now;
    debugLog(event.currentTarget === window ? "scroll" : "vvscroll");
  };
  const onTouch = (event: TouchEvent) => debugLog(event.type);
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter") debugLog("Enter");
  };
  const onFocus = (event: FocusEvent) => {
    const target = event.target;
    const name =
      target instanceof HTMLElement
        ? (target.getAttribute("aria-label") ?? target.tagName)
        : "?";
    debugLog(`${event.type} ${name}`);
  };
  viewport?.addEventListener("resize", onResize);
  viewport?.addEventListener("scroll", onScroll);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("touchstart", onTouch, {
    capture: true,
    passive: true,
  });
  window.addEventListener("touchend", onTouch, {
    capture: true,
    passive: true,
  });
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("focusin", onFocus);
  window.addEventListener("focusout", onFocus);
  cleanup = () => {
    viewport?.removeEventListener("resize", onResize);
    viewport?.removeEventListener("scroll", onScroll);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("touchstart", onTouch, true);
    window.removeEventListener("touchend", onTouch, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("focusin", onFocus);
    window.removeEventListener("focusout", onFocus);
  };
  debugLog("start");
}

function stop() {
  cleanup?.();
  cleanup = null;
  box?.remove();
  for (const ruler of rulers) ruler.remove();
  box = null;
  logView = null;
  rulers = [];
  lines.length = 0;
}
