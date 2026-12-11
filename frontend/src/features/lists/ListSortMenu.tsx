"use client";

import { Icon } from "@/components/Icon";
import type { ListSort } from "@/types/api";
import { ChoiceMenu, type ChoiceSection } from "./ChoiceMenu";
import { LIST_SORT_LABELS } from "./listSort";

// 利用者の指示：「更新日」「作成日」を見出しにして「新しい順」「古い順」を並べ、手動で並べ替えは見出しなしで最後に置く。
// 区切り線で3つに分ける
const SECTIONS: readonly ChoiceSection<ListSort>[] = [
  {
    heading: "更新日",
    options: [
      {
        value: "updated_newest",
        label: "新しい順",
        name: LIST_SORT_LABELS.updated_newest,
      },
      {
        value: "updated_oldest",
        label: "古い順",
        name: LIST_SORT_LABELS.updated_oldest,
      },
    ],
  },
  {
    heading: "作成日",
    options: [
      {
        value: "created_newest",
        label: "新しい順",
        name: LIST_SORT_LABELS.created_newest,
      },
      {
        value: "created_oldest",
        label: "古い順",
        name: LIST_SORT_LABELS.created_oldest,
      },
    ],
  },
  {
    heading: null,
    options: [{ value: "custom", label: LIST_SORT_LABELS.custom }],
  },
];

type Props = {
  sort: ListSort;
  // 選んでいる並び順を押し直しても呼ぶ。使い回した画面（D-148）は、読み直しが届くまで前に開いたときの並び順を出すので、
  // 同じに見えても保存の内容と違うことがある（Laravel は同じ並び順なら何も変えない）
  onChange: (sort: ListSort) => void;
  // D-171：同じ画面にリストとまとめ表示の2つを置くので、読み上げの名前で分ける（「まとめ表示の並び順」）
  label?: string;
};

/**
 * SC-05-11・D-170（利用者が案から選んだ）：自分のリスト一覧の上の右端に置く、並び順の切り替え。
 * まとめ表示のカードにも、「まとめ表示」の見出しの右端に同じものを置く（SC-05-9・D-171）。
 * 押すとメニューを開き、更新日・作成日（それぞれ新しい順・古い順）と手動で並べ替えから選ぶ。
 * 選んだら閉じて、カードはすぐ並べ直す（保存は OwnListIndex が裏で送る）。
 */
export function ListSortMenu({ sort, onChange, label = "並び順" }: Props) {
  return (
    <ChoiceMenu
      label={label}
      sections={SECTIONS}
      value={sort}
      onChange={onChange}
      buttonClassName="flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-muted press hover:bg-sunken"
      widthClassName="w-44"
    >
      <Icon name="sort" className="size-4" />
      <span className="sr-only">{label}：</span>
      {LIST_SORT_LABELS[sort]}
    </ChoiceMenu>
  );
}
