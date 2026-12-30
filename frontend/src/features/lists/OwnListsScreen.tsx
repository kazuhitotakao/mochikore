import type { ComponentProps, ReactNode } from "react";
import { AppLink } from "@/components/AppLink";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { OwnListIndex } from "./OwnListIndex";

/**
 * SC-05 自分のリスト一覧の画面。サーバーが描くページ（app/lists/(index)/page.tsx）と、
 * 通信できないときに端末に覚えた内容から描く画面（features/offline/OfflineScreen、D-304）で使う
 */
export function OwnListsScreen({
  avatar,
  notice,
  ...index
}: Omit<ComponentProps<typeof OwnListIndex>, "children"> & {
  avatar: string | null;
  // D-304：端末に覚えた内容で出していることの知らせ。見出しの下に出す
  notice?: ReactNode;
}) {
  return (
    <main className="flex flex-col gap-6 py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-medium">自分のリスト</h1>
        {/* 写真の長押しで、iPhone のリンクのプレビュー（四角い枠）を出さない（Avatar と同じ理由） */}
        <AppLink
          href="/account"
          prefetch={false}
          aria-label="アカウント設定"
          className="tap-target shrink-0 rounded-full transition-[filter] select-none [-webkit-touch-callout:none] pressed:brightness-90 pressed:duration-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <Avatar src={avatar} size="md" />
        </AppLink>
      </div>

      {notice}

      <OwnListIndex {...index}>
        {/* D-73：自分のリストと見分けられるよう、公開リストへの入口は地球の印付きのカードにする */}
        <AppLink
          href="/public/lists"
          prefetch={false}
          className="flex items-center gap-3 card px-4 py-3 press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Icon name="public" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">公開リストを探す</span>
          </span>
          <Icon name="chevron" className="size-5 -rotate-90 text-faint" />
        </AppLink>
      </OwnListIndex>
    </main>
  );
}
