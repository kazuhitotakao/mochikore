"use client";

import { useCallback, useId, useLayoutEffect, useRef } from "react";

// D-145（利用者の指示）：文字数は、上限の80%に達してから出す
const COUNTER_THRESHOLD = 0.8;

// 文字数と、入力した文字の間に空ける幅
const GAP_PX = 6;

/**
 * 欄の種類。input は1行の欄、growing は書いた分だけ縦に伸びる欄（持ち物名・メモ）、
 * fixed は高さが決まっていて中が動く欄（リストの説明文）。
 */
export type CounterKind = "input" | "growing" | "fixed";

// 入力した文字の最後の位置を測るための、見えない写し（画面に1つだけ置く）
let mirror: HTMLDivElement | null = null;

// 文字の並び方（幅・折り返し）を決める見た目だけを写す
const TEXT_PROPERTIES = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-numeric",
  "font-feature-settings",
  "letter-spacing",
  "word-spacing",
  "line-height",
  "text-transform",
  "text-indent",
  "tab-size",
  "white-space",
  "word-break",
  "overflow-wrap",
  "line-break",
];

/**
 * 入力した文字の最後が、欄の左端からどこまで来ているか。折り返す欄は最後の行の右端。
 * 欄と同じ書体・幅・折り返し方の写しに文字を置き、最後に置いた目印の位置で測る。
 */
function textEnd(
  field: HTMLInputElement | HTMLTextAreaElement,
  kind: CounterKind,
): number {
  if (!mirror) {
    mirror = document.createElement("div");
    mirror.setAttribute("aria-hidden", "true");
    Object.assign(mirror.style, {
      position: "absolute",
      top: "0",
      left: "-9999px",
      visibility: "hidden",
      boxSizing: "content-box",
      padding: "0",
      border: "0",
    });
    document.body.appendChild(mirror);
  }
  const style = getComputedStyle(field);
  for (const name of TEXT_PROPERTIES) {
    mirror.style.setProperty(name, style.getPropertyValue(name));
  }
  const paddingLeft = parseFloat(style.paddingLeft);
  if (kind === "input") {
    mirror.style.whiteSpace = "pre";
    mirror.style.width = "auto";
  } else {
    mirror.style.width = `${field.clientWidth - paddingLeft - parseFloat(style.paddingRight)}px`;
  }
  mirror.textContent = field.value;
  const marker = document.createElement("span");
  // 幅のない文字。最後の行がちょうど埋まっていても、同じ行の終わりに置かれる
  marker.textContent = "​";
  mirror.appendChild(marker);
  return parseFloat(style.borderLeftWidth) + paddingLeft + marker.offsetLeft;
}

/**
 * D-145（利用者の指示）：文字数（「80/100」の形）を、入力欄の中の右端に小さく出す。
 * 出すのは、上限の80%に達していて、その欄にカーソルがある間だけ（D-143：ふだんの画面には出さない）。
 * 80%未満は出さず、欄の幅をすべて使う。80%以上は、文字数のための行を作らず、入力した文字とも重ねない：
 * 最後の行（1行の欄はその行）の文字の右に文字数が入る空きがあれば、欄の幅はそのままで右端に出す。
 * 空きがなくなったら、欄の右に文字数の幅を空ける（折り返す欄は行ごとに余白を変えられないので、欄全体の右を空ける）。
 * 一度空けたら、80%を下回るまで空けたままにする（入力のたびに空けたり戻したりすると、折り返しと高さが何度も変わるため）。
 * 高さが決まっていて中が動く欄（fixed）は、どの行が見えているか分からないので、出すときはいつも右を空ける。
 * 文字数はコードポイントで数える（C-01）。
 */
export function useCharCounter({
  value,
  max,
  kind,
}: {
  value: unknown;
  max: number | undefined;
  kind: CounterKind;
}) {
  const id = useId();
  const counterRef = useRef<HTMLSpanElement | null>(null);
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  // 欄の右を空けているか
  const reserved = useRef(false);
  const length = typeof value === "string" ? [...value].length : 0;
  const shown =
    max !== undefined && length >= Math.ceil(max * COUNTER_THRESHOLD);

  // 描いた後、色を塗る前に、文字数の位置と欄の右の余白を決める（入力のたびに測り直す）
  useLayoutEffect(() => {
    const field = fieldRef.current;
    const counter = counterRef.current;
    if (!field) return;
    if (!counter) {
      // 80%未満は文字数を出さず、欄の幅をすべて使う
      reserved.current = false;
      field.style.paddingRight = "";
      return;
    }

    const style = getComputedStyle(field);
    if (kind !== "input") {
      // 折り返す欄は、いちばん下の行の上下の中央にそろえる
      const lineHeight = parseFloat(style.lineHeight) || counter.offsetHeight;
      const bottom =
        parseFloat(style.marginBottom) +
        parseFloat(style.borderBottomWidth) +
        parseFloat(style.paddingBottom) +
        (lineHeight - counter.offsetHeight) / 2;
      counter.style.bottom = `${bottom}px`;
    }

    const fieldBox = field.getBoundingClientRect();
    const counterLeft = counter.getBoundingClientRect().left - fieldBox.left;
    const wasReserved = reserved.current;
    if (
      !reserved.current &&
      kind !== "fixed" &&
      counterLeft - textEnd(field, kind) >= GAP_PX
    ) {
      return;
    }
    reserved.current = true;
    field.style.paddingRight = `${fieldBox.width - counterLeft - parseFloat(style.borderRightWidth) + GAP_PX}px`;
    // 1行の欄で、最後に入力しているときは、空けた分だけ文字を左へ送って続きを見せる
    if (
      kind === "input" &&
      !wasReserved &&
      document.activeElement === field &&
      field.selectionEnd === field.value.length
    ) {
      field.scrollLeft = field.scrollWidth;
    }
  });

  // 欄の ref に渡す（文字の位置を測るため）
  const attachField = useCallback(
    (node: HTMLInputElement | HTMLTextAreaElement | null) => {
      fieldRef.current = node;
    },
    [],
  );

  const counter =
    max !== undefined && shown ? (
      <span
        ref={counterRef}
        id={id}
        // 押しても欄に届くよう、文字数は押せないようにする。見出しの中でも太字にしない
        // 幅は「100/100」のように上限の桁で決め、数が増えても左端（空ける幅）を動かさない
        style={{ minWidth: `${String(max).length * 2 + 1}ch` }}
        className={`pointer-events-none invisible absolute text-right right-[calc(1.5px+0.5rem)] text-xs leading-4 font-normal tabular-nums group-focus-within/count:visible ${kind === "input" ? "top-1/2 -translate-y-1/2" : ""} ${length >= max ? "text-danger" : "text-muted"}`}
      >
        <span className="sr-only">文字数</span>
        {length}/{max}
      </span>
    ) : null;

  return {
    attachField,
    counter,
    // 読み上げでも、出している間は文字数を伝える
    describedBy: shown ? id : undefined,
  };
}

// 欄と文字数を包む。flex の中でも外でも、包む前の欄と同じ幅になるようにする
export const COUNTER_WRAPPER = "group/count relative flow-root min-w-0 flex-1";

export function joinIds(...ids: (string | undefined)[]): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined === "" ? undefined : joined;
}
