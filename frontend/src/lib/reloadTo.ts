import { forgetLastScreen } from "./lastScreenMemory";

/**
 * D-148：ログイン・ログアウト・会員登録・退会の後は、ページを読み込み直して移る。
 * 手元（メモリ）に残した画面と、最後に見ていたリストの内容（features/lists/listSnapshot）を捨て、
 * 同じ端末で別の人がログインしたときに、前の人の画面が使い回されないようにするため。
 * D-182：ホーム画面から開き直したときに戻す最後の画面も、同じ理由で忘れる。
 */
export function reloadTo(path: string): void {
  forgetLastScreen();
  window.location.replace(path);
}
