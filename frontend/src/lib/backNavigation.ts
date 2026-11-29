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
 * 裏で最新の内容に読み直す（Next.js は戻る・進むのときだけ前の画面を使い回す）。
 * 来た画面でないとき（直接開いた・別の画面から来た）は、今までどおり行き先を読み込んで移る。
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
  // Next.js が同じ popstate で戻った先を描き直した後に、その画面を読み直す
  window.addEventListener(
    "popstate",
    () => window.setTimeout(() => router.refresh(), 0),
    { once: true },
  );
  window.history.back();
}
