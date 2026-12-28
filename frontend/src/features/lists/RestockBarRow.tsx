"use client";

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Icon } from "@/components/Icon";
import type { PackingListItem } from "@/types/api";
import {
  RESTOCK_BAR_ATTRIBUTE,
  restockBarNames,
  restockBarRest,
  restockNameWidth,
} from "./restockBar";

type Props = {
  // 「買い足し候補」。買い物以外のリストでは「そろそろやること」（reuseWords、D-287）
  heading: string;
  // 上の行に出す候補（1件以上。restockBarCandidates）
  candidates: readonly PackingListItem[];
  // 行を押した：「選んで追加」（SC-08）を「いつもの」で開く
  onOpen: () => void;
  // 「×」を押した：今出している候補を見送る
  onSkip: () => void;
  // ページを読み込んだ直後（端末に覚えた値を読む前）にだけ渡す文（restockBarScript）
  script?: string;
  // 選ぶ表示の間（D-100）。一覧が上下に動かないよう、場所は残して見せない
  idle?: boolean;
};

// 名前の幅の上限を決める数（globals.css の restock-name）。em は行の文字の大きさに合わせて変わる。
// rest は名前のほかに要る幅（「・」1em、名前との間0.5em、「ほか19件」約4.2em）を少し多めに取ったもの。
// other は、並べるもう1つの名前のおおよその幅（restockNameWidth）。短い名前の余りを、この名前に回す
type NameWidth = {
  min: string;
  rest: string;
  count: number;
  plain: string;
  other: number;
};

function nameStyle({
  min,
  rest,
  count,
  plain,
  other,
}: NameWidth): CSSProperties {
  return {
    "--restock-name-min": min,
    "--restock-name-rest": rest,
    "--restock-name-count": count,
    "--restock-name-plain": plain,
    "--restock-name-other": `${other}em`,
  } as CSSProperties;
}

// 幅に収まるなら first を、収まらなければ rest を見せる（globals.css の restock-fit）
function Fit({ first, rest }: { first: ReactNode; rest: ReactNode }) {
  return (
    <span className="restock-fit">
      <span className="restock-fit-rest">{rest}</span>
      <span className="restock-fit-first">{first}</span>
    </span>
  );
}

/**
 * D-279（利用者の指示）：くり返し使うリスト（D-286）の SC-07 で、リスト名（共同編集ではメンバー）の下に出す1行（SC-07-30）。
 * 「［しおり］買い足し候補　牛乳・卵 ほか2件　›　×」。買い忘れに気づけるよう控えめに知らせるだけで、チェック欄は置かず、
 * ここから直接は追加しない。行を押すと「選んで追加」の「いつもの」を開き、「×」で今出している候補を見送る。
 * 一覧と一緒に動き、上には固定しない。候補が0件なら、この部品ごと出さない（余白も残さない）。
 * 名前は2件まで出し、幅に収まらなければ「1件とほかn件」→「件数だけ」に替える。2行にはしない。
 * 見た目の名前は読ませず、ボタンの読み上げに候補をまとめて入れる
 */
export function RestockBarRow({
  heading,
  candidates,
  onOpen,
  onSkip,
  script,
  idle = false,
}: Props) {
  const row = useRef<HTMLDivElement>(null);
  // 読み込んだ直後の文が付けた印（出さない・名前を隠す）は、覚えた値で描き直したら外す
  useLayoutEffect(() => {
    if (script === undefined)
      row.current?.removeAttribute(RESTOCK_BAR_ATTRIBUTE);
  }, [script]);

  const total = candidates.length;
  const names = restockBarNames(candidates);
  const pairRest = restockBarRest(total, 2);
  const oneRest = restockBarRest(total, 1);
  const rest = (text: string) =>
    text && <span className="shrink-0 pl-[0.5em]">{text}</span>;

  const count = <>{total}件</>;
  const one = (
    <>
      <span
        className="restock-name"
        style={nameStyle({
          min: "4em",
          rest: oneRest ? "5em" : "0.1em",
          count: 1,
          plain: "5.5em",
          other: 0,
        })}
      >
        {names[0]}
      </span>
      {rest(oneRest)}
    </>
  );
  // 2件を並べるときは、幅を半分ずつに分ける。片方が短ければ、その余りをもう片方に回す
  // （「卵・洗濯用の洗剤」を、空きがあるのに「卵・洗濯用の…」と省かない）
  const pairWidth = (other: string) =>
    nameStyle({
      min: "5em",
      rest: pairRest ? "6em" : "1.1em",
      count: 2,
      plain: "5em",
      other: restockNameWidth(other),
    });
  const pair = names.length === 2 && (
    <>
      <span className="restock-name" style={pairWidth(names[1])}>
        {names[0]}
      </span>
      <span className="shrink-0">・</span>
      <span className="restock-name" style={pairWidth(names[0])}>
        {names[1]}
      </span>
      {rest(pairRest)}
    </>
  );
  const oneOrCount = <Fit first={one} rest={count} />;
  const summary =
    names.length === 2
      ? `${names[0]}・${names[1]}${pairRest && ` ${pairRest}`}`
      : `${names[0]}${oneRest && ` ${oneRest}`}`;

  return (
    <div
      ref={row}
      // 読み込んだ直後の文が印を付けるので、サーバーで描いた属性との違いを知らせない
      suppressHydrationWarning
      // 押せる範囲（高さ44px）は上下の余白に重ね、行の場所は取りすぎない
      className={`-my-2 flex items-center ${idle ? "invisible" : ""}`}
    >
      <button
        type="button"
        aria-label={`${heading}：${summary}`}
        onClick={onOpen}
        className="-ml-2 flex h-11 min-w-0 flex-1 items-center gap-1.5 rounded-lg pr-1 pl-2 text-left text-sm press focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand large:text-base"
      >
        <Icon name="save" className="size-4.5 text-brand large:size-5" />
        <span className="shrink-0">{heading}</span>
        <span
          aria-hidden="true"
          data-restock-names=""
          className="@container ml-1.5 h-5 min-w-0 flex-1 leading-5 text-muted large:h-6 large:leading-6"
        >
          {pair ? <Fit first={pair} rest={oneOrCount} /> : oneOrCount}
        </span>
        <Icon name="chevron" className="size-4 -rotate-90 text-faint" />
      </button>
      {/* 行と押し間違えにくいよう、印は小さく右端に離して置く。押せる範囲は44px四方 */}
      <button
        type="button"
        aria-label={`${heading}を閉じる`}
        onClick={onSkip}
        className="-mr-3.5 flex size-11 shrink-0 items-center justify-center rounded-full text-muted press focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        <Icon name="close" className="size-4" />
      </button>
      {script !== undefined && (
        <script dangerouslySetInnerHTML={{ __html: script }} />
      )}
    </div>
  );
}
