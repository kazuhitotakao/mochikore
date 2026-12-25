"use client";

import type { Ref } from "react";
import { Icon } from "@/components/Icon";
import type { PurchaseReturn, PurchaseSuggestion } from "./purchaseSuggestions";

type Props = {
  ref?: Ref<HTMLDivElement>;
  suggestions: PurchaseSuggestion[];
  // 候補から戻した結果。「リストに戻しました。」と「元に戻す」か、失敗の理由
  returned: PurchaseReturn | null;
  onReturn: (itemId: number) => void;
  onUndo: (itemId: number) => void;
};

/**
 * D-277（利用者が案から選んだ）：買い物のリストの追加欄で、打っている名前に合うこのリストの項目を、入力欄の上に重ねて出す。
 * 押すと新しい項目を作らずに、その項目のチェックを外して今日のリストへ戻す。チェックが外れている項目は「追加済み」で押せない。
 * 同じ名前の項目は、グループの名前と前回のチェックで見分ける。
 * 戻した結果もここに出す。入力中は画面下の通知がキーボードに隠れる（指の端末では下の帯も出さない）ので、
 * 「いつもの」と同じ文と「元に戻す」を、見ている入力欄のすぐ上に出す（スマホとパソコンで同じ場所）。
 * 置き場所（上か下か）は AddItemRow が測って data-below を付ける
 */
export function PurchaseSuggestionList({
  ref,
  suggestions,
  returned,
  onReturn,
  onUndo,
}: Props) {
  return (
    <div
      ref={ref}
      // 押しても名前の欄からカーソルを外さない（欄外へ移ったとして確定・閉じないように。キーボードも下げない）
      onMouseDown={(event) => event.preventDefault()}
      className="absolute right-0 bottom-full left-7 z-30 mb-1 menu overflow-y-auto overscroll-contain py-1 data-below:top-full data-below:bottom-auto data-below:mt-1 data-below:mb-0 large:left-8 xlarge:left-9"
    >
      {returned?.error && (
        <p role="alert" className="px-3 py-2 text-sm text-danger">
          {returned.error}
        </p>
      )}
      {returned?.returned && (
        <div
          role="status"
          className="flex min-h-11 items-center justify-between gap-3 px-3 py-1 text-sm"
        >
          <span className="min-w-0 wrap-break-word">
            「{returned.returned.name}」をリストに戻しました。
          </span>
          <button
            type="button"
            onClick={() => returned.returned && onUndo(returned.returned.id)}
            className="btn-outline btn-sm tap-target shrink-0"
          >
            元に戻す
          </button>
        </div>
      )}
      {suggestions.length > 0 && (
        <ul
          aria-label="このリストの項目"
          className={returned ? "border-t border-line-soft" : undefined}
        >
          {suggestions.map((suggestion) => {
            const content = (
              <>
                {suggestion.added ? (
                  // 押せないので印は出さず、名前の左端だけそろえる
                  <span aria-hidden="true" className="size-4 shrink-0" />
                ) : (
                  <Icon name="plus" className="size-4 text-brand" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={`wrap-break-word ${suggestion.added ? "text-muted" : ""}`}
                  >
                    {suggestion.name}
                  </span>
                  {suggestion.groupName !== null && (
                    <span className="line-clamp-1 text-xs text-muted">
                      {suggestion.groupName}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs whitespace-nowrap text-muted">
                  {suggestion.added ? "追加済み" : suggestion.lastChecked}
                </span>
              </>
            );
            const rowClass =
              "flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left";
            return (
              <li key={suggestion.id}>
                {suggestion.added ? (
                  <div className={rowClass}>{content}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onReturn(suggestion.id)}
                    className={`${rowClass} rounded-lg press focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand`}
                  >
                    {content}
                    <span className="sr-only">（リストに戻す）</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
