import type { ReactNode } from "react";
import type { PublicPackingListDetail } from "@/types/api";
import { PublicBadge } from "./PublicBadge";
import { SelectMark } from "./SelectionList";
import { tagLabel } from "./tags";
import { listSections } from "./ungroupedPlacement";

type Item = PublicPackingListDetail["items"][number];

// SC-11-8・SC-18-6「選んで取り込む」の選ぶ表示（F-33、D-118）
export type PublicListSelection = {
  selectedIds: ReadonlySet<number>;
  // 渡した持ち物がすべて選ばれていれば外し、そうでなければまとめて選ぶ（1件のときは選ぶ・外す）
  onToggle: (itemIds: number[]) => void;
};

type Props = {
  list: PublicPackingListDetail;
  mode: "general" | "limited";
  // D-154：SC-11 では、上に残した「←」の行がリスト名の隠れたことを調べるので、見出しに付ける
  headingId?: string;
  // D-160：限定公開のリスト（SC-18）の「…」。「←」の行がないので、リスト名の行の右端に置く
  titleAside?: ReactNode;
  // D-203：公開リスト詳細（SC-11）だけ、説明の下にいいねとコピーした人の数を置く
  reactions?: ReactNode;
  // 選んでいる間だけ渡す
  selection?: PublicListSelection;
};

/**
 * 公開リスト詳細（SC-11-2〜4）と限定公開のリスト（SC-18-2〜4、D-114）で共通の、見出しと持ち物。
 */
export function PublicListContent({
  list,
  mode,
  selection,
  headingId,
  titleAside,
  reactions,
}: Props) {
  return (
    <>
      <div className="flex flex-col gap-2">
        {titleAside ? (
          <div className="flex items-start gap-3">
            <h1
              id={headingId}
              className="min-w-0 flex-1 text-2xl font-medium wrap-break-word"
            >
              {list.title}
            </h1>
            {titleAside}
          </div>
        ) : (
          <h1 id={headingId} className="text-2xl font-medium wrap-break-word">
            {list.title}
          </h1>
        )}
        <p className="flex flex-wrap items-center gap-2">
          <span className="tag-category">{list.category.name}</span>
          <PublicBadge mode={mode} />
        </p>
        {/* D-82：公開リストのタグ（限定公開のリンクにはない）。カードと同じ押せない文字にする
            （利用者の指示：押すと思わぬうちに公開リスト一覧へ移ってしまうため。タグで探すのは一覧の「タグで探す」） */}
        {list.tags && list.tags.length > 0 && (
          <ul aria-label="タグ" className="tag-hash">
            {list.tags.map((name) => (
              <li key={name}>{tagLabel(name)}</li>
            ))}
          </ul>
        )}
        {list.description && (
          <p className="whitespace-pre-wrap wrap-break-word">
            {list.description}
          </p>
        )}
        {reactions}
      </div>
      {/* D-61・95：作成者の非表示設定と切り離し、チェック済みも名前だけで表示する */}
      {list.groups.length === 0 ? (
        <PublicItems
          items={list.items}
          indented={false}
          selection={selection}
        />
      ) : (
        listSections(list.groups, list.items).map(
          ({ key, group, items }, index, sections) => {
            // D-295：グループの間・上に置いた未分類の持ち物は、SC-07 と同じく見出しを置かず、下げずに並べる
            if (!group && index < sections.length - 1) {
              return (
                <section key={key} aria-label="グループに入っていない項目">
                  <PublicItems
                    items={items}
                    indented={false}
                    selection={selection}
                  />
                </section>
              );
            }
            const name = group?.name ?? "未分類";
            return (
              <section
                key={key}
                aria-label={name}
                className="flex flex-col gap-1"
              >
                {/* D-73：SC-07と同じく、見出しを薄い緑の背景と太字にし、中の持ち物を1段右に下げる。
                    名前付きグループと見分けられるよう、未分類の見出しは控えめな生成りの背景にする */}
                <SectionHeading
                  name={name}
                  items={items}
                  className={group ? "bg-brand-soft" : "bg-sand"}
                  selection={selection}
                />
                <PublicItems items={items} indented selection={selection} />
              </section>
            );
          },
        )
      )}
    </>
  );
}

function SectionHeading({
  name,
  items,
  className,
  selection,
}: {
  name: string;
  items: Item[];
  className: string;
  selection?: PublicListSelection;
}) {
  const count = (
    <>
      <span className="text-sm font-normal whitespace-nowrap text-muted">
        （{items.length}件）
      </span>
    </>
  );

  if (!selection) {
    return (
      <h2
        className={`rounded-lg px-3 py-3 font-bold wrap-break-word ${className}`}
      >
        {name}
        {count}
      </h2>
    );
  }

  // D-118（利用者の指示）：見出し（「未分類」も）を押すと、中の持ち物をまとめて選ぶ・外す（SC-07-21と同じ）
  const ids = items.map((item) => item.id);
  const selected =
    ids.length > 0 && ids.every((id) => selection.selectedIds.has(id));
  return (
    <h2 className={`rounded-lg font-bold wrap-break-word ${className}`}>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${name}（まとめて選ぶ）`}
        disabled={ids.length === 0}
        onClick={() => selection.onToggle(ids)}
        className="flex min-h-12 w-full items-center gap-2 px-3 text-left disabled:cursor-default"
      >
        <SelectMark selected={selected} />
        <span className="min-w-0 flex-1">
          {name}
          {count}
        </span>
      </button>
    </h2>
  );
}

function PublicItems({
  items,
  indented,
  selection,
}: {
  items: Item[];
  // グループの見出しの下に並べるときは、1段右に下げる
  indented: boolean;
  selection?: PublicListSelection;
}) {
  return (
    <ul className={`flex flex-col ${indented ? "pl-6" : ""}`}>
      {items.map((item) => {
        const content = (
          <>
            {item.name}
            <ItemMemo memo={item.memo} />
          </>
        );
        return selection ? (
          <li key={item.id} className="border-b border-line-soft">
            <button
              type="button"
              aria-pressed={selection.selectedIds.has(item.id)}
              onClick={() => selection.onToggle([item.id])}
              className="flex min-h-12 w-full items-center gap-2 px-2 text-left"
            >
              <SelectMark selected={selection.selectedIds.has(item.id)} />
              <span className="min-w-0 flex-1 wrap-break-word">{content}</span>
            </button>
          </li>
        ) : (
          <li
            key={item.id}
            className="border-b border-line-soft px-2 py-3 wrap-break-word"
          >
            {content}
          </li>
        );
      })}
    </ul>
  );
}

// D-141：持ち物名のすぐ下に、小さめの薄い文字でメモを出す（SC-07 と同じ見た目）。公開リストは公開した時点のメモ（D-136）
function ItemMemo({ memo }: { memo: string | null }) {
  if (memo === null) return null;

  return (
    <span className="block text-sm whitespace-pre-wrap text-muted">
      <span className="sr-only">メモ：</span>
      {memo}
    </span>
  );
}
