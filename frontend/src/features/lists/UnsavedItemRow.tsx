"use client";

import { trimLikeLaravel } from "@/features/auth/validation";
import { FIRST_LINE } from "./ItemRow";
import { SaveFailedNotice } from "./SaveFailedNotice";
import type { UnsavedItem } from "./unsavedItems";
import { normalizeMemo } from "./validation";

type Props = {
  item: UnsavedItem;
  onRetry: () => void;
  onDiscard: () => void;
};

/**
 * D-149（利用者が案から選んだ）：保存できるまでの持ち物の行。保存できた行（ItemRow）と同じ位置・大きさで出し、
 * 保存できたら入れ替える（ずれて見えないように、チェック欄・名前・メモ・「…」の幅を同じにする）。
 * 保存できるまでは押せない：チェック欄は追加欄と同じ押せない四角にし、「…」・名前の編集・ドラッグ・スワイプ・選ぶ表示の対象にしない。
 * 失敗したら行を残し、行の下に理由と「もう一度追加」「取り消す」を出す。自動では送り直さない（V-08・C-04・C-05）。
 */
export function UnsavedItemRow({ item, onRetry, onDiscard }: Props) {
  // 保存した後の値と同じに見せる（Laravel が前後の空白を消し、メモの改行をそろえる、C-01・V-33）
  const name = trimLikeLaravel(item.name);
  const memo = normalizeMemo(item.memo);
  const failed = item.error !== null;

  return (
    <li
      aria-busy={!failed}
      className="flex flex-col border-b border-line-soft bg-background"
    >
      <div className="flex flex-col gap-1">
        {/* 行の高さは保存できた行と同じ（「…」の高さ。指の端末では「…」を出さないので行が持つ、D-190） */}
        <div
          className={`flex min-h-12 gap-2 py-0.5 xsmall:min-h-10 large:min-h-14 xlarge:min-h-16 ${memo ? "items-start" : "items-center"}`}
        >
          <span className={memo ? FIRST_LINE : "contents"}>
            <input
              type="checkbox"
              disabled
              checked={false}
              aria-label={`${name}（${failed ? "追加できませんでした" : "保存中"}）`}
              className="size-5 shrink-0 large:size-6 xlarge:size-7"
            />
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={`wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl ${memo ? "pt-2.5 xsmall:pt-2 large:pt-3 xlarge:pt-4" : ""}`}
            >
              {name}
            </p>
            {memo && (
              <p className="pb-2.5 text-sm whitespace-pre-wrap text-muted wrap-break-word xsmall:pb-1.5 large:pb-3 xlarge:pb-4 xsmall:text-xs large:text-base xlarge:text-lg">
                <span className="sr-only">メモ：</span>
                {memo}
              </p>
            )}
          </div>
          {/* 保存できた行の「…」と同じ幅・高さを空け、入れ替えたときに名前の折り返しと行の高さを変えない。
              D-190：指の端末では保存できた行も「…」を出さないので、空けない */}
          <span
            aria-hidden="true"
            className="min-h-11 min-w-11 xsmall:min-h-9 large:min-h-13 xlarge:min-h-15 pointer-coarse:hidden"
          />
        </div>
        {item.error !== null && (
          <SaveFailedNotice
            error={item.error}
            retryLabel="もう一度追加"
            onRetry={onRetry}
            onDiscard={onDiscard}
          />
        )}
      </div>
    </li>
  );
}
