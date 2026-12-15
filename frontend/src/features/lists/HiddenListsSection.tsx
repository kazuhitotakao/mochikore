"use client";

import { useId, type MouseEvent, type Ref } from "react";
import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import type { PackingListSummary } from "@/types/api";

type Props = {
  // 非表示にしているリスト。一覧と同じ並び順で届く
  lists: PackingListSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // 「一覧に戻す」。index は押した行の位置で、戻した後のカーソルの移し先を決めるのに使う
  onRestore: (list: PackingListSummary, index: number) => void;
  // リスト名を押してリストを開くとき
  onOpenList: (event: MouseEvent<HTMLAnchorElement>) => void;
  toggleRef: Ref<HTMLButtonElement>;
  rowsRef: Ref<HTMLUListElement>;
};

/**
 * SC-05・D-238：一覧から非表示にしたリストを、リストの一覧の下にたたんで並べる。
 * 検索・カテゴリーの絞り込み（D-206）にかかわらず全部出し、リスト名からリストの内容（SC-07）を開ける。
 * 削除・抜けるは、一覧に戻してからカードの「…」・左スワイプで行う。
 */
export function HiddenListsSection({
  lists,
  open,
  onOpenChange,
  onRestore,
  onOpenList,
  toggleRef,
  rowsRef,
}: Props) {
  const contentId = useId();

  return (
    <section className="flex flex-col gap-2">
      {/* グループをたたむ矢印（D-110）と同じ向き。開いているときは下向き、たたんだときは右向き */}
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => onOpenChange(!open)}
        className="-ml-1 flex min-h-11 items-center gap-1 self-start rounded-lg pr-2 pl-1 text-sm font-medium text-muted press-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <Icon
          name="chevron"
          className={`size-5 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
        非表示のリスト（{lists.length}件）
      </button>
      <div id={contentId}>
        {open && (
          <ul ref={rowsRef} className="flex flex-col card">
            {lists.map((list, index) => (
              <li
                key={list.id}
                className="flex items-center gap-3 border-b border-line-soft py-1 pr-2 pl-4 last:border-b-0"
              >
                <AppLink
                  href={`/lists/${list.id}`}
                  onClick={(event) => {
                    onOpenList(event);
                    rememberOpeningTitle(`/lists/${list.id}`, {
                      title: list.title,
                      listBadges: {
                        category: list.category.name,
                        isPublic: list.is_public,
                        hasShareLink: list.has_share_link,
                        isCollaborating:
                          !list.is_owner || list.member_count > 0,
                        isInviting: list.is_inviting,
                      },
                    });
                  }}
                  className="min-w-0 flex-1 rounded-lg py-2.5 wrap-break-word press-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  {/* D-218：ピン留めしたまま隠したリストは、カードと同じくピンの印を出す */}
                  {list.is_pinned && (
                    <span
                      title="ピン留め中"
                      className="mr-1 inline-block align-[-0.125em] text-brand"
                    >
                      <Icon name="pin" className="size-4" />
                      <span className="sr-only">ピン留め中</span>
                    </span>
                  )}
                  {list.title}
                </AppLink>
                <button
                  type="button"
                  data-restore-list
                  aria-label={`${list.title}を一覧に戻す`}
                  onClick={() => onRestore(list, index)}
                  className="shrink-0 btn-outline btn-sm"
                >
                  一覧に戻す
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
