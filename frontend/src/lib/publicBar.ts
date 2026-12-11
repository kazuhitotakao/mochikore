// D-209（利用者が案から選んだ）：自分のリスト一覧（SC-05）で、公開リストの入口を画面の下の帯（PublicListsBar）に出していたか。
// 帯を出すかはリストの件数で決まるので、一覧が届くまで分からない。届いてから出すと、右下の「＋」が帯の分だけ上へ動くため、
// 前に出していたかをこの端末のブラウザに覚え、読み込み中の骨組み（ListIndexLoading）から同じ形で描く。
// <html> の data-public-bar に付け、見た目は globals.css の public-bar: で変える。
// このファイルはサーバーでも読む（layout.tsx）ので、ブラウザの機能を使う処理は置かない。

/** 出していたら "1"。出していなければ置かない。件数やリストの名前は入れない */
export const PUBLIC_BAR_KEY = "mochikore:public-bar";
export const PUBLIC_BAR_ATTRIBUTE = "data-public-bar";

/**
 * ページの最初（<head>）で動かす文。React が動く前に覚えた値を読んで印を付け、骨組みを最初から同じ形で描く。
 * この時点では lib/deviceMemory.ts を使えないので、localStorage を直接読む（lib/textSize.ts の文と同じ）
 */
export const PUBLIC_BAR_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(PUBLIC_BAR_KEY)})==="1")document.documentElement.setAttribute(${JSON.stringify(PUBLIC_BAR_ATTRIBUTE)},"")}catch(e){}})()`;
