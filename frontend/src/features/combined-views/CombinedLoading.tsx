"use client";

import { Fragment, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { LoadingRows } from "@/components/LoadingRows";
import { openingTitleOf } from "@/lib/openingTitle";
import { SPLIT_LIST_COUNT, useCombinedLayout } from "./useCombinedLayout";

// URL のパスからまとめ表示のID（/combined/{id}）を取り出す
const VIEW_PATH = /^\/combined\/([1-9][0-9]*)$/;

/**
 * D-148：まとめ表示（SC-20）を初めて開くとき、中身が届くまでの画面。押した瞬間にこの画面へ切り替わる。
 * 押したカードから受け取ったまとめ表示の名前を、本物と同じ位置に出す。
 * D-173（利用者の指示）：リストの場所には、待ちが長いときだけ、リストの数だけ見出しと項目の薄い線を出す（SC-07 と同じ）。
 * D-125：2件を並べる分割表示では、本物と同じく名前を「←」の行に小さく出し、上下を覚えた比率で分ける
 * （画面の大きさは CSS の split: が決める）。
 * URL を直接開いたときは名前もリストの数も分からないので、「←」と1つ分の線だけ
 */
export function CombinedLoading() {
  const pathname = usePathname();
  const opening = openingTitleOf(pathname);
  const viewId = Number(VIEW_PATH.exec(pathname)?.[1] ?? 0);
  const { layout } = useCombinedLayout(viewId);
  const split = opening?.listCount === SPLIT_LIST_COUNT && layout.split;
  const listCount = Math.max(opening?.listCount ?? 1, 1);
  const areaStyle = {
    "--split-top": layout.ratio,
    "--split-bottom": 1 - layout.ratio,
  } as CSSProperties;

  return (
    <main data-wide-page className="flex flex-col py-8" aria-busy="true">
      <p role="status" className="sr-only">
        読み込み中
      </p>
      {/* 並びと間は SC-20（CombinedViewDetail）の外枠・「←」の行・名前・リストの並びにそろえる */}
      <div
        data-split={split ? "" : undefined}
        className="flex flex-col gap-4 split:fixed split:inset-x-0 split:top-0 split:mx-auto split:h-dvh split:w-full split:max-w-[640px] split:gap-2 split:bg-background split:px-5 split:pt-3 split:sm:border-x split:sm:border-line"
      >
        <div className="flex flex-wrap items-start gap-x-3 gap-y-6 split:flex-nowrap split:items-center">
          <BackLink href="/lists" />
          {opening && (
            <h1 className="order-last basis-full text-2xl font-medium wrap-break-word split:order-none split:line-clamp-2 split:min-w-0 split:flex-1 split:basis-auto split:text-base split:leading-snug">
              {opening.title}
            </h1>
          )}
          {/* 本物の行は右端の「…」（44px）で高さが決まるので、同じ高さの空きを置いて名前の位置をそろえる
              （「←」は下を4px詰めている（BackLink の -mb-1）ので、空きがないと名前が4px上にずれる。通常表示でも置く） */}
          <span aria-hidden="true" className="ml-auto size-11 shrink-0" />
        </div>
        <div
          style={split ? areaStyle : undefined}
          className="flex flex-col gap-8 lg:grid lg:grid-cols-[repeat(auto-fit,minmax(20rem,1fr))] lg:items-start lg:gap-x-6 split:min-h-0 split:flex-1 split:gap-0"
        >
          {Array.from({ length: listCount }, (_, index) => (
            <Fragment key={index}>
              {/* 分割表示の境界線（SplitDivider）と同じ高さの空き */}
              {split && index === 1 && (
                <div className="-mx-5 hidden h-7 shrink-0 split:block" />
              )}
              <div
                className={
                  split
                    ? `split:min-h-0 split:basis-0 split:overflow-hidden ${index === 0 ? "split:grow-[calc(var(--split-top)*1000)]" : "split:grow-[calc(var(--split-bottom)*1000)]"}`
                    : undefined
                }
              >
                <LoadingRows
                  rows={4}
                  listItems
                  head={
                    // リストの見出し（ListDetail の renderCombinedHeader）と同じ高さ・幅。名前の場所に短い線を置く。
                    // 項目の行までの間は、通常は12px、分割表示は8px（本物と同じ）
                    <div className="-mx-5 mb-3 flex min-h-12 items-center border-b border-line-soft px-5 split:mb-2 lg:mx-0 lg:px-0 large:min-h-14 xlarge:min-h-16">
                      <span className="h-3.5 w-1/3 rounded bg-sunken" />
                    </div>
                  }
                />
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    </main>
  );
}
