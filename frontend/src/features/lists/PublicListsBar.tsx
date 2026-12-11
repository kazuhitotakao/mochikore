import { AppLink } from "@/components/AppLink";
import { Icon, type IconName } from "@/components/Icon";

const LINKS: { href: string; label: string; icon: IconName }[] = [
  { href: "/lists/published", label: "自分の公開リスト", icon: "heart" },
  { href: "/public/lists", label: "公開リストを探す", icon: "public" },
];

/**
 * SC-05-13・D-209（利用者が案から選んだ）：公開リストの2つの入口を画面の下に固定する帯。リストが多いと一覧の下のカードまで遠いので、
 * 検索欄を出す件数（D-206）から、カードの代わりに出す。並びはカードと同じ（D-204）。
 * 親は画面下に固定した入れ物（OwnListIndex）
 */
export function PublicListsBar() {
  return (
    <nav aria-label="公開リスト" className="grid grid-cols-2 gap-2 px-5 py-2">
      {LINKS.map(({ href, label, icon }) => (
        <AppLink
          key={href}
          href={href}
          prefetch={false}
          className="flex min-h-11 items-center justify-center gap-1.5 card text-sm font-medium whitespace-nowrap text-brand press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {/* 幅の狭いスマホでは文字が枠いっぱいになるので、アイコンを省く */}
          <Icon name={icon} className="size-4.5 max-[359px]:hidden" />
          {label}
        </AppLink>
      ))}
    </nav>
  );
}
