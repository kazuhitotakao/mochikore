"use client";

import { useRef } from "react";
import { Icon } from "@/components/Icon";
import { LimitedInput } from "@/components/LimitedInput";
import { ChoiceMenu } from "./ChoiceMenu";
import { KEYWORD_MAX_LENGTH } from "./publicSearch";
import type { OwnListSearch } from "./useOwnListSearch";

type Props = {
  search: OwnListSearch;
  // 読み上げる、探す一覧の名前（「自分のリスト」など）
  label: string;
  // 言葉・カテゴリーを変えたとき（開いているメニュー・左スワイプのカードを閉じる）
  onChange: () => void;
};

/**
 * SC-05-12・D-206（利用者が案から選んだ）：自分のリスト一覧・自分の公開リスト（SC-21、D-210）のカードの上に置く、
 * リスト名の検索とカテゴリーの絞り込み。「検索」ボタンは置かず、入力・選択するとすぐ絞り込む。
 */
export function OwnListSearchBar({ search, label, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const { keyword, category, categories } = search;

  return (
    <form
      role="search"
      aria-label={label}
      onSubmit={(event) => {
        // 入力と同時に絞り込んでいるので、Enter（スマホのキーボードの「検索」）ではキーボードを閉じて結果を見せるだけ
        event.preventDefault();
        input.current?.blur();
      }}
      className="flex items-center gap-2"
    >
      {/* 枠の中に、虫めがね・入力欄・「×」を並べる。押した所がどこでも入力を始められるよう label にする */}
      <label className="field flex min-w-0 flex-1 items-center gap-2 py-0 pr-0">
        <Icon name="search" className="size-5 text-muted" />
        <LimitedInput
          ref={input}
          maxChars={KEYWORD_MAX_LENGTH}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="リスト名で探す"
          placeholder="リスト名で探す"
          value={keyword}
          onChange={(event) => {
            search.changeKeyword(event.target.value);
            onChange();
          }}
          onCompositionStart={search.startComposing}
          onCompositionEnd={(event) =>
            search.finishComposing(event.currentTarget.value)
          }
          // 消すボタンは、指で押しやすい大きさの「×」を自分で置く（ブラウザが出すものは環境で形が違う）
          className="block h-10 bg-transparent pr-2 outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {keyword !== "" && (
          <button
            type="button"
            aria-label="検索の言葉を消す"
            onClick={() => {
              search.finishComposing("");
              onChange();
              input.current?.focus();
            }}
            className="tap-target -ml-2 flex h-10 w-11 shrink-0 items-center justify-center rounded-lg text-muted press hover:bg-sunken"
          >
            <Icon name="close" className="size-5" />
          </button>
        )}
      </label>
      {/* カテゴリーが1種類だけなら、選んでも変わらないので出さない */}
      {categories.length >= 2 && (
        <ChoiceMenu
          label="カテゴリー"
          sections={[
            {
              heading: null,
              options: [
                {
                  value: null,
                  label: "すべて",
                  note: `${search.totalCount}件`,
                },
                ...categories.map(({ id, name, count }) => ({
                  value: id,
                  label: name,
                  note: `${count}件`,
                })),
              ],
            },
          ]}
          value={category?.id ?? null}
          onChange={(next: number | null) => {
            search.changeCategory(next);
            onChange();
          }}
          // 絞り込んでいる間は、カテゴリーの名前と薄い緑の地で示す
          buttonClassName={`field flex items-center gap-1 pr-2 text-sm ${category ? "border-brand bg-brand-soft font-medium text-brand-deep press-soft" : "text-muted press"}`}
          widthClassName="w-60"
          long
        >
          {category && <span className="sr-only">カテゴリー：</span>}
          {category?.name ?? "カテゴリー"}
          <Icon name="chevron" className="size-4" />
        </ChoiceMenu>
      )}
      <p role="status" className="sr-only">
        {search.active
          ? search.results.length > 0
            ? `${search.results.length}件見つかりました。`
            : "見つかりませんでした。"
          : ""}
      </p>
    </form>
  );
}
