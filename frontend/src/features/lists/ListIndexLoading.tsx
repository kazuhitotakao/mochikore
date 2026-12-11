import { NewListButton } from "./NewListButton";
import { PublicListsBar } from "./PublicListsBar";

/**
 * D-174：自分のリスト一覧（SC-05）の中身が届くまでの画面。アプリを開いた直後に白い画面が続かないよう、
 * 見出しと写真の場所を本物と同じ位置にすぐ出す。リストのカードの場所には、待ちが長いときだけ
 * 薄い枠と線を出す（リストの内容を開くときの線と同じ出し方、D-173）。
 * 写真は届くまで分からないので、写真の丸の場所だけを地の色で取っておく
 */
export function ListIndexLoading() {
  return (
    <main className="flex flex-col gap-6 py-8" aria-busy="true">
      <p role="status" className="sr-only">
        読み込み中
      </p>
      {/* 並びと間は SC-05 の page.tsx の見出しの行にそろえ、中身が届いても動かないようにする */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium">自分のリスト</h1>
        <span
          aria-hidden="true"
          className="size-9 shrink-0 rounded-full bg-brand-soft"
        />
      </div>
      {/* カードは本物（OwnListCard）と同じ枠・余白で、名前の行とカテゴリーの札の行の場所に線を置く */}
      <div aria-hidden="true" className="loading-rows-late flex flex-col gap-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="card flex flex-col gap-1 px-4 py-3">
            <span className="flex h-6 items-center">
              <span
                className={`h-3 rounded bg-sunken ${index % 2 === 0 ? "w-2/5" : "w-3/5"}`}
              />
            </span>
            <span className="mt-1 flex h-6 items-center">
              <span className="h-5 w-16 rounded-full bg-sunken" />
            </span>
          </div>
        ))}
      </div>
      {/* D-177：右下の「＋」も本物（OwnListIndex の画面下の入れ物）と同じ位置にすぐ出し、届くのを待たずに押せるようにする。
          100件かは届くまで分からないので押せる形で出す（100件なら SC-06 の保存で「リストは100件までです。」）。
          D-209：前に開いたときに公開リストの帯を出していた端末では、帯も最初から出し、届いたときに「＋」が上へ動かないようにする */}
      <div className="pointer-events-none fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-line pb-[env(safe-area-inset-bottom)] public-bar:pointer-events-auto public-bar:border-t public-bar:bg-background public-bar:sm:border-x">
        <NewListButton />
        <div className="hidden public-bar:block">
          <PublicListsBar />
        </div>
      </div>
    </main>
  );
}
