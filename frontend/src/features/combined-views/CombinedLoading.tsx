"use client";

import { usePathname } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { openingTitleOf } from "@/lib/openingTitle";
import { SPLIT_LIST_COUNT, useCombinedLayout } from "./useCombinedLayout";

// URL のパスからまとめ表示のID（/combined/{id}）を取り出す
const VIEW_PATH = /^\/combined\/([1-9][0-9]*)$/;

/**
 * D-148：まとめ表示（SC-20）を初めて開くとき、中身が届くまでの画面。押した瞬間にこの画面へ切り替わる。
 * 押したカードから受け取ったまとめ表示の名前を、本物と同じ位置に出す。リストの場所には何も出さない（利用者の指示）。
 * D-125：2件を並べる分割表示では、本物と同じく名前を「←」の行に小さく出す（画面の大きさは CSS の split: が決める）。
 * URL を直接開いたときは名前が分からないので、「←」だけ
 */
export function CombinedLoading() {
  const pathname = usePathname();
  const opening = openingTitleOf(pathname);
  const viewId = Number(VIEW_PATH.exec(pathname)?.[1] ?? 0);
  const { layout } = useCombinedLayout(viewId);
  const split = opening?.listCount === SPLIT_LIST_COUNT && layout.split;

  return (
    <main data-wide-page className="flex flex-col py-8" aria-busy="true">
      <p role="status" className="sr-only">
        読み込み中
      </p>
      {/* 並びと間は SC-20（CombinedViewDetail）の外枠・「←」の行・名前にそろえる */}
      <div
        data-split={split ? "" : undefined}
        className="flex flex-col split:fixed split:inset-x-0 split:top-0 split:mx-auto split:w-full split:max-w-[640px] split:bg-background split:px-5 split:pt-3 split:sm:border-x split:sm:border-line"
      >
        <div className="flex flex-wrap items-start gap-x-3 gap-y-6 split:flex-nowrap split:items-center">
          <BackLink href="/lists" />
          {opening && (
            <h1 className="order-last basis-full text-2xl font-medium wrap-break-word split:order-none split:line-clamp-2 split:min-w-0 split:flex-1 split:basis-auto split:text-base split:leading-snug">
              {opening.title}
            </h1>
          )}
          {/* 分割表示の本物の行は右端のボタン（44px）で高さが決まるので、同じ高さの空きを置いて名前の位置をそろえる */}
          <span
            aria-hidden="true"
            className="ml-auto hidden size-11 shrink-0 split:block"
          />
        </div>
      </div>
    </main>
  );
}
