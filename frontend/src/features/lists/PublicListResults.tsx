"use client";

import { AppLink } from "@/components/AppLink";
import { useReusedReadFailure } from "@/features/auth/useReusedReadFailure";
import { clientApi } from "@/lib/api/client";
import { useReusedValue } from "@/lib/pageReuse";
import { AuthorChip } from "./AuthorChip";
import { CarriedNoticeBar } from "./CarriedNoticeBar";
import { PreviewablePublicListLink } from "./PublicListPreview";
import { ReactionCounts } from "./ReactionCounts";
import { tagLabel } from "./tags";
import type { PublicListIndex } from "@/types/api";
import { PUBLIC_RESULTS_MEMORY } from "./publicResultsMemory";
import {
  type PublicListPage,
  publicListDetailHref,
  publicListHref,
  toPublicListPage,
} from "./publicSearch";

type Props = {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
  // 検索条件・ページ（URLのクエリをそのまま。D-81：Laravel で確かめる）
  search: string;
  page: PublicListPage;
};

/**
 * SC-10 公開リストの検索結果とページ移動。D-148：使い回して出したときは、裏で同じ条件の結果（API-15）だけを読み直す
 * （画面ごとの読み直しは、手元に残した自分のリスト一覧（SC-05）なども捨ててしまうため）
 */
export function PublicListResults({
  renderId,
  search,
  page: initialPage,
}: Props) {
  const handleFailure = useReusedReadFailure();
  // D-208：読み直しとページ移動は、出している並び順のまま行う。並び順を選んでいないときの並びが途中で変わっても、
  // 上の切り替えの表示と食い違ったり、次のページで同じリストが2回出たりしないように
  const sorted = new URLSearchParams(search);
  sorted.set("sort", initialPage.sort);
  const { lists, currentPage, lastPage } = useReusedValue(
    renderId,
    // 最後に分かっている結果は、検索条件・ページごとに覚える
    `${PUBLIC_RESULTS_MEMORY}${sorted}`,
    initialPage,
    async () =>
      toPublicListPage(
        await clientApi<PublicListIndex>(`/public/lists?${sorted}`, {
          includeMeta: true,
        }),
      ),
    handleFailure,
  );
  // 詳細から戻る先は、開いていたURLのまま（D-81。手元に残した画面をそのまま使えるように）
  const query = new URLSearchParams(search);

  return (
    <>
      {lists.length === 0 ? (
        <p>見つかりませんでした。</p>
      ) : (
        <ul aria-label="検索結果" className="flex flex-col gap-3">
          {lists.map((list) => (
            <li key={list.id}>
              {/* D-258：指で長押しすると中身のプレビューを出す */}
              <PreviewablePublicListLink
                href={publicListDetailHref(list.id, query)}
                publicListId={list.id}
                title={list.title}
                prefetch={false}
                className="card flex flex-col gap-1 px-4 py-3 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <h2 className="font-medium wrap-break-word">{list.title}</h2>
                {list.description && (
                  <p className="line-clamp-2 text-sm text-muted">
                    {list.description}
                  </p>
                )}
                {/* D-82：付けたタグ。押せない文字で並べる（押して探すのは上の「タグで探す」だけ。詳細 SC-11 でも押せない） */}
                {list.tags.length > 0 && (
                  <p className="tag-hash">
                    {list.tags.map((name) => (
                      <span key={name}>{tagLabel(name)}</span>
                    ))}
                  </p>
                )}
                {/* D-32（利用者の指示）：表示名はカテゴリーと同じ行の右端（カードの右下）に置き、リスト名の幅を削らない。
                    行に入りきらない長い名前は「…」で省き、カードの高さを変えない（全部の名前は詳細で出す） */}
                <div className="mt-1 flex items-center gap-2">
                  <span className="tag-category shrink-0">
                    {list.category.name}
                  </span>
                  {/* D-203：いいね・コピーした人の数はカテゴリーの右。表示名の札（右端）より先に場所を取る */}
                  <ReactionCounts
                    likes={list.likes_count}
                    copies={list.copies_count}
                  />
                  {list.author_display_name && (
                    <AuthorChip
                      name={list.author_display_name}
                      singleLine
                      className="ml-auto min-w-0"
                    />
                  )}
                </div>
              </PreviewablePublicListLink>
            </li>
          ))}
        </ul>
      )}
      <nav
        aria-label="ページ移動"
        className="flex items-center justify-between gap-3"
      >
        {currentPage > 1 ? (
          <AppLink
            href={publicListHref(sorted, currentPage - 1)}
            prefetch={false}
            className="btn-outline px-4"
          >
            前へ
          </AppLink>
        ) : (
          <span className="px-4 py-2 text-faint">前へ</span>
        )}
        <span className="text-sm text-muted">
          {currentPage} / {lastPage}ページ
        </span>
        {currentPage < lastPage ? (
          <AppLink
            href={publicListHref(sorted, currentPage + 1)}
            prefetch={false}
            className="btn-outline px-4"
          >
            次へ
          </AppLink>
        ) : (
          <span className="px-4 py-2 text-faint">次へ</span>
        )}
      </nav>
      {/* D-230：公開リスト詳細（SC-11）で自分の公開リストを削除して戻ったときの結果 */}
      <CarriedNoticeBar />
    </>
  );
}
