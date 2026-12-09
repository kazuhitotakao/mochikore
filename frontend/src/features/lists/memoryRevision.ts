// D-148・D-198：画面を使い回すために覚えた内容（公開・共有の結果、最後に見ていたリスト、自分のリスト一覧）の新しさを比べる番号。
// 覚えるたびに1つ増やす。一覧を読んだときの番号より後に覚えたものだけを、使い回した一覧に重ねる。メモリだけに持つ
let revision = 0;

/** 今の番号。読み始めたときに控え、それより後に覚えたものと読んだ内容を比べる */
export function currentRevision(): number {
  return revision;
}

/** 新しい番号。何かを覚えるときに使う */
export function nextRevision(): number {
  return ++revision;
}
