// D-182（利用者が案から選んだ）：ホーム画面から開いたもちこれ（D-115）を閉じて開き直したとき、最後に開いていた画面と
// スクロールの位置から始める。開き先（manifest の start_url、D-147）は自分のリスト一覧（/lists）のままにし、
// 開いた直後に下の文が覚えた画面へ移す。覚えるのは lib/lastScreenMemory.ts（画面を離れるとき）。
// このファイルはサーバーでも読む（layout.tsx）ので、ブラウザの機能を使う処理は置かない。

/** 最後の画面（localStorage）。中身は { url, scrollY, panes? }。URL・位置・リストの ID だけで、名前などは入れない */
export const LAST_SCREEN_KEY = "mochikore:last-screen";
/** 開き直した後の最初の画面で使う分（sessionStorage）。スクロールの位置を戻したら消す */
export const RESTORE_KEY = "mochikore:restore";
/** このアプリを開いてから、ページを読み込んだことがある印（sessionStorage）。閉じて開き直すと消えている */
const LAUNCHED_KEY = "mochikore:launched";
/** ホーム画面から開いているか。iPhone の古い Safari は navigator.standalone で見分ける */
export const STANDALONE_MEDIA = "(display-mode: standalone)";
/** manifest.ts の start_url（D-147）。開き直したときに最初に読み込む画面 */
export const START_PATH = "/lists";

/**
 * ページの最初（<head>）で動かす文。開き直した直後の最初の読み込みだけ、覚えた画面へ移す。
 * React を待たずに移り、一覧（SC-05）を描いてから別の画面へ変わって見えないようにする。移る間は画面を隠し、
 * 3秒たっても移れない（通信できないなど）ときは隠すのをやめる。
 * 閉じて開き直したかは sessionStorage の印で見分ける（アプリの中の読み込み直し・ログインの後は印が残っているので移らない）。
 * ブラウザで開いたとき・再読み込みでは移らない。覚えた画面が一覧なら移らず、スクロールの位置だけを戻す。
 * 覚えた値は同じサイトのパス（/ で始まり、// や /\ で始まらない）だけを受け付ける。
 */
export const LAST_SCREEN_SCRIPT = `(function(){try{var t=sessionStorage;if(t.getItem(${JSON.stringify(LAUNCHED_KEY)}))return;t.setItem(${JSON.stringify(LAUNCHED_KEY)},"1");if(location.pathname!==${JSON.stringify(START_PATH)}||location.search)return;if(!(matchMedia(${JSON.stringify(STANDALONE_MEDIA)}).matches||navigator.standalone===true))return;var n=performance.getEntriesByType("navigation")[0];if(n&&n.type!=="navigate")return;var r=localStorage.getItem(${JSON.stringify(LAST_SCREEN_KEY)});if(!r)return;var s=JSON.parse(r),u=s&&s.url;if(typeof u!=="string"||u.charAt(0)!=="/"||u.charAt(1)==="/"||u.charAt(1)==="\\\\")return;t.setItem(${JSON.stringify(RESTORE_KEY)},r);if(u===location.pathname)return;var d=document.documentElement;d.style.visibility="hidden";setTimeout(function(){d.style.visibility=""},3000);location.replace(u)}catch(e){}})()`;
