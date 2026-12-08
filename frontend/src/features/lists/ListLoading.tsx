"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { LoadingRows } from "@/components/LoadingRows";
import {
  combinedViewIdFrom,
  combinedViewPath,
} from "@/features/combined-views/returnPath";
import { openingTitleOf } from "@/lib/openingTitle";
import { ListBadges } from "./ListBadges";

/**
 * D-148：リストの内容（SC-07）を初めて開くとき、中身が届くまでの画面。押した瞬間にこの画面へ切り替わる。
 * 押したカード・リスト名から受け取ったリスト名・カテゴリー・状態の印を、本物の見出しと同じ位置に出す。
 * 項目の場所には、待ちが長いときだけ薄い線を出す（D-173、利用者の指示）。
 * URL を直接開いたときは名前が分からないので、「←」と線だけ。
 * 「←」はいつもの戻り先（まとめ表示から開いたときはまとめ表示）へ押せる
 */
export function ListLoading() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const combinedViewId = combinedViewIdFrom(
    searchParams.get("from") ?? undefined,
  );
  const opening = openingTitleOf(pathname);

  return (
    <main className="flex flex-1 flex-col py-8" aria-busy="true">
      <p role="status" className="sr-only">
        読み込み中
      </p>
      {/* 並びと間は SC-07（ListDetail）の「←」の行と見出しにそろえ、中身が届いても動かないようにする */}
      <div className="flex flex-col gap-4">
        <div className="mb-2 flex items-start justify-between gap-3">
          <BackLink
            href={
              combinedViewId === null
                ? "/lists"
                : combinedViewPath(combinedViewId)
            }
          />
          <p className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2">
            {opening?.listBadges && <ListBadges {...opening.listBadges} />}
          </p>
          {/* 本物の画面と同じ幅で印を折り返すため、右側の操作ボタンの場所を空けておく。 */}
          <span aria-hidden="true" className="w-20 shrink-0" />
        </div>
        {opening && (
          <h1 className="min-w-0 text-2xl font-medium wrap-break-word">
            {opening.title}
          </h1>
        )}
        {/* D-173（利用者の指示）：待ちが長いときだけ、項目の場所に薄い線を出す（よく使う項目と同じ形） */}
        <LoadingRows rows={4} listItems />
      </div>
    </main>
  );
}
