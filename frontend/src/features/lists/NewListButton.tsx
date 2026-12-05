"use client";

import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";

type Props = {
  // D-50：自分のリストが100件のとき。押せない見た目にし、押したら理由を知らせる（onLimitReached）
  limitReached?: boolean;
  onLimitReached?: () => void;
};

/**
 * SC-05-3（D-177、利用者が案から選んだ）：新しいリスト（SC-06）を作る丸い「＋」。リストが多くても
 * いちばん下までスクロールせずに押せるよう、画面の右下に浮かべる（SC-07 の「＋」と同じ形、D-154）。
 * 親は画面下に固定した入れ物を用意し、これはその上に浮かぶ（画面下の通知が出ている間は通知の上）。
 * 骨組み（ListIndexLoading）にも同じ位置に置き、中身が届いても動かないようにする
 */
export function NewListButton({ limitReached = false, onLimitReached }: Props) {
  return (
    <div className="pointer-events-none absolute right-5 bottom-full mb-5">
      {limitReached ? (
        // 押せないことが分からないまま何も起きないと迷うので、disabled にはせず、押したら理由を出す
        <button
          type="button"
          aria-disabled="true"
          aria-label="新しいリスト"
          onClick={onLimitReached}
          className="pointer-events-auto add-button"
        >
          <Icon name="plus" className="size-7" />
        </button>
      ) : (
        <AppLink
          href="/lists/new"
          prefetch={false}
          aria-label="新しいリスト"
          className="pointer-events-auto add-button"
        >
          <Icon name="plus" className="size-7" />
        </AppLink>
      )}
    </div>
  );
}
