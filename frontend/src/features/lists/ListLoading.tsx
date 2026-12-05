"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { BackLink } from "@/components/BackLink";
import { LoadingRows } from "@/components/LoadingRows";
import {
  combinedViewIdFrom,
  combinedViewPath,
  listPagePath,
} from "@/features/combined-views/returnPath";
import { openingTitleOf } from "@/lib/openingTitle";
import { OrganizeItemsLink } from "./OrganizeItemsLink";
import { isShowChecked, SHOW_CHECKED_PARAM } from "./showChecked";

/**
 * D-148：リストの内容（SC-07）を初めて開くとき、中身が届くまでの画面。押した瞬間にこの画面へ切り替わる。
 * 押したカード・リスト名から受け取ったリスト名とカテゴリーを、本物の見出しと同じ位置に出す。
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
  const listId = /^\/lists\/([1-9][0-9]*)$/.exec(pathname)?.[1];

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
            {opening?.category && (
              <span className="tag">{opening.category}</span>
            )}
          </p>
        </div>
        {opening && (
          // D-184：リスト名の右の「項目を整理」も同じ位置に出し、リスト名の折り返しを本物の見出しとそろえる。
          // 中身を待たずに押せる（行き先は SC-07 と同じ URL）
          <div className="flow-root">
            {listId && (
              <div className="float-right ml-3 flex items-center gap-2">
                <OrganizeItemsLink
                  href={listPagePath(`/lists/${listId}/grouping`, {
                    showChecked: isShowChecked(
                      searchParams.get(SHOW_CHECKED_PARAM) ?? undefined,
                    ),
                    combinedViewId,
                  })}
                />
              </div>
            )}
            <h1 className="text-2xl font-medium wrap-break-word">
              {opening.title}
            </h1>
          </div>
        )}
        {/* D-173（利用者の指示）：待ちが長いときだけ、項目の場所に薄い線を出す（よく使う項目と同じ形） */}
        <LoadingRows rows={4} listItems />
      </div>
    </main>
  );
}
