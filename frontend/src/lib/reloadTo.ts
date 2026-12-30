import { writeStored } from "./deviceMemory";
import { forgetLastScreen } from "./lastScreenMemory";
import { forgetOffline } from "./offlineContents";
import { PUBLIC_BAR_KEY } from "./publicBar";
import { forgetUnsentChecks } from "./unsentChecksMemory";

// 端末に覚えた中身を消すのを待つ長さ。ふつうは数ミリ秒で終わる
const FORGET_WAIT_MS = 1000;

/**
 * D-148：ログイン・ログアウト・会員登録・退会の後は、ページを読み込み直して移る。
 * 手元（メモリ）に残した画面と、最後に見ていたリストの内容（features/lists/listSnapshot）を捨て、
 * 同じ端末で別の人がログインしたときに、前の人の画面が使い回されないようにするため。
 * D-182・D-209：ホーム画面から開き直したときに戻す最後の画面と、公開リストの帯を出していたかも、同じ理由で忘れる。
 * D-303：まだ送っていないチェックも、別の人のログインで送らないよう忘れる。
 * D-304：端末に覚えたリストの中身も消す。消し終わってから移る（消すのが遅いときは、待たずに移る）。
 */
export function reloadTo(path: string): void {
  forgetLastScreen();
  forgetUnsentChecks();
  writeStored(PUBLIC_BAR_KEY, null);
  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    window.location.replace(path);
  };
  void forgetOffline().then(leave);
  setTimeout(leave, FORGET_WAIT_MS);
}
