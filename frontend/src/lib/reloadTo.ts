import { writeStored } from "./deviceMemory";
import { forgetLastScreen } from "./lastScreenMemory";
import { PUBLIC_BAR_KEY } from "./publicBar";
import { forgetUnsentChecks } from "./unsentChecksMemory";

/**
 * D-148：ログイン・ログアウト・会員登録・退会の後は、ページを読み込み直して移る。
 * 手元（メモリ）に残した画面と、最後に見ていたリストの内容（features/lists/listSnapshot）を捨て、
 * 同じ端末で別の人がログインしたときに、前の人の画面が使い回されないようにするため。
 * D-182・D-209：ホーム画面から開き直したときに戻す最後の画面と、公開リストの帯を出していたかも、同じ理由で忘れる。
 * D-303：まだ送っていないチェックも、別の人のログインで送らないよう忘れる。
 */
export function reloadTo(path: string): void {
  forgetLastScreen();
  forgetUnsentChecks();
  writeStored(PUBLIC_BAR_KEY, null);
  window.location.replace(path);
}
