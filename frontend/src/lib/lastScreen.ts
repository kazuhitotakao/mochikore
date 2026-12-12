// D-182（利用者が案から選んだ）：ホーム画面から開いたもちこれ（D-115）を閉じて開き直したとき、最後に開いていた画面と
// スクロールの位置から始める。開き先（manifest の start_url、D-147）は自分のリスト一覧（/lists）のままにし、
// 開いた直後に下の文が覚えた画面へ移す。覚えるのは lib/lastScreenMemory.ts（画面を離れるとき）。
// D-220（利用者が案から選んだ）：一覧を読み込んでから移ると白い画面が長いので、閉じるときに移る先を Cookie にも書き、
// 開き先を読み込むときにサーバー（app/lists/(index)/layout.tsx）が最初から覚えた画面へ移す。下の文は、Cookie が
// 届かなかったときの控え。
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
 * D-220：閉じたときに移る先（最後の画面の URL だけ）。画面が見えなくなったときに書き、ページを読み込むたびに
 * 下の文が消す。残っているのは「見えなくなってから次に読み込むまで」だけで、その間に開き先が読み込まれたら
 * 閉じて開き直したとみなす。サーバーへ送るので、ログインの印とは別の名前にし、URL のほかは入れない
 */
export const RESUME_COOKIE = "mochikore_resume";

// 覚えない画面。ここにいるときは前に覚えた画面のままにする。トップ（SC-01）・ログインまわりは開き直しても使わず、
// 招待（SC-19）・限定公開（SC-18）・メールアドレスの変更の確認（SC-13）はリンクの印（token・署名）を URL に持つため
export const NOT_REMEMBERED = [
  /^\/$/,
  /^\/(login|register|forgot-password|reset-password|verify-email)(\/|$)/,
  /^\/(invite|shared)\//,
  /^\/account\/email$/,
];

/**
 * D-220：Cookie の値から、サーバーが移してよい行き先を返す（だめなら null）。
 * 同じサイトのパスだけを受け付け、開き先そのもの（/lists）と覚えない画面は移さない（一覧へ戻す画面へ移ると、
 * 行き来が止まらなくなるため）
 */
export function resumePath(value: string | undefined): string | null {
  if (!value || value.length > 1000) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (value.startsWith("/\\")) return null;
  let url: URL;
  try {
    url = new URL(value, "https://mochikore.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "https://mochikore.invalid") return null;
  // 末尾の / は Next.js が外して移し直すので、外してから比べる（/lists/ を通すと一覧との間で行き来が止まらない）
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  if (pathname === START_PATH) return null;
  if (NOT_REMEMBERED.some((pattern) => pattern.test(pathname))) return null;
  return pathname + url.search;
}

/**
 * ページの最初（<head>）で動かす文。開き直した直後の最初の読み込みだけ、覚えた画面へ移す。
 * React を待たずに移り、一覧（SC-05）を描いてから別の画面へ変わって見えないようにする。移る間は画面を隠し、
 * 3秒たっても移れない（通信できないなど）ときは隠すのをやめる。
 * 閉じて開き直したかは sessionStorage の印で見分ける（アプリの中の読み込み直し・ログインの後は印が残っているので移らない）。
 * ブラウザで開いたとき・再読み込みでは移らない。覚えた画面が一覧なら移らず、スクロールの位置だけを戻す。
 * サーバーが Cookie で先に移したとき（D-220）は、着いた画面が覚えた画面なので、スクロールの位置だけを戻す。
 * 覚えた値は同じサイトのパス（/ で始まり、// や /\ で始まらない）だけを受け付ける。
 * D-220 の Cookie は、どのページでも読み込んだらすぐ消す（アプリの中で一覧を読み込み直したときに移さないため）。
 */
export const LAST_SCREEN_SCRIPT = `(function(){try{document.cookie=${JSON.stringify(`${RESUME_COOKIE}=; Path=/; Max-Age=0`)};var t=sessionStorage;if(t.getItem(${JSON.stringify(LAUNCHED_KEY)}))return;t.setItem(${JSON.stringify(LAUNCHED_KEY)},"1");if(!(matchMedia(${JSON.stringify(STANDALONE_MEDIA)}).matches||navigator.standalone===true))return;var n=performance.getEntriesByType("navigation")[0];if(n&&n.type!=="navigate")return;var r=localStorage.getItem(${JSON.stringify(LAST_SCREEN_KEY)});if(!r)return;var s=JSON.parse(r),u=s&&s.url;if(typeof u!=="string"||u.charAt(0)!=="/"||u.charAt(1)==="/"||u.charAt(1)==="\\\\")return;if(u===location.pathname+location.search){t.setItem(${JSON.stringify(RESTORE_KEY)},r);return}if(location.pathname!==${JSON.stringify(START_PATH)}||location.search)return;t.setItem(${JSON.stringify(RESTORE_KEY)},r);var d=document.documentElement;d.style.visibility="hidden";setTimeout(function(){d.style.visibility=""},3000);location.replace(u)}catch(e){}})()`;
