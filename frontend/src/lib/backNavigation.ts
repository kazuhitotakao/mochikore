import type { useRouter } from "next/navigation";

type Router = ReturnType<typeof useRouter>;

// Navigation API（Chrome・Edge・Safari 26 など）のうち、ここで使う分だけ。TypeScript の型にまだ入っていない
type NavigationLike = {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
};

/**
 * D-146：ひとつ前の履歴が、行き先と同じ画面（パスと ? の後ろが同じ）か。
 * Navigation API が使えないブラウザでは分からないので false にする（今までどおり読み直して移る）。
 */
export function isPreviousEntry(href: string): boolean {
  const navigation = (window as Window & { navigation?: NavigationLike })
    .navigation;
  const index = navigation?.currentEntry?.index;
  if (!navigation || index === undefined || index < 1) return false;
  const previous = navigation.entries()[index - 1]?.url;
  if (!previous) return false;
  const from = new URL(previous);
  const to = new URL(href, window.location.href);
  return (
    from.origin === to.origin &&
    from.pathname === to.pathname &&
    from.search === to.search
  );
}

/**
 * D-146（利用者の指示）：来た画面へ戻るときは、ブラウザの戻ると同じく手元に残った画面（スクロールの位置も）をすぐ出し、
 * 裏で最新の内容に読み直す。読み直すのは戻った先の画面の components/RefreshWhenReused（D-148。ブラウザの戻るでも同じ）。
 * 来た画面でないとき（直接開いた・別の画面から来た）は、今までどおり行き先へ移る（30分以内に開いた画面なら、それも使い回す）。
 */
export function goBackTo(
  router: Router,
  href: string,
  fallback: "push" | "replace" = "push",
): void {
  if (!isPreviousEntry(href)) {
    router[fallback](href);
    return;
  }
  window.history.back();
}
