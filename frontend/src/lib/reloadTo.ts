/**
 * D-148：ログイン・ログアウト・会員登録・退会の後は、ページを読み込み直して移る。
 * 手元（メモリ）に残した画面と、最後に見ていたリストの内容（features/lists/listSnapshot）を捨て、
 * 同じ端末で別の人がログインしたときに、前の人の画面が使い回されないようにするため。
 */
export function reloadTo(path: string): void {
  window.location.replace(path);
}
