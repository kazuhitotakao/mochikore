// D-266（利用者が案から選んだ）：共同編集の表示名に添える丸。表示名の頭文字を、人ごとの色で出す。
// 色の番号は Laravel が人ごとに決めて返す（MemberName の color。同じリストの中で重ならない）。

// 番号の順に並べた丸の色（地と頭文字）。色は globals.css の member-1〜6、数は Laravel の PackingList::MEMBER_COLORS にそろえる
const MEMBER_COLOR_CLASSES = [
  "bg-member-1-soft text-member-1",
  "bg-member-2-soft text-member-2",
  "bg-member-3-soft text-member-3",
  "bg-member-4-soft text-member-4",
  "bg-member-5-soft text-member-5",
  "bg-member-6-soft text-member-6",
];

// 番号が届かないとき（画面が先に新しくなり、API がまだ color を返していない間）は、色味のない4番目にする
const FALLBACK_CLASS = MEMBER_COLOR_CLASSES[3];

export function memberColorClass(color: number | undefined): string {
  return (
    (color === undefined ? undefined : MEMBER_COLOR_CLASSES[color]) ??
    FALLBACK_CLASS
  );
}

// 表示名の頭文字。絵文字や濁点を重ねた文字を途中で切らないよう、見た目の1文字で取る
export function memberInitial(name: string): string {
  if (typeof Intl.Segmenter === "function") {
    const [first] = new Intl.Segmenter("ja", {
      granularity: "grapheme",
    }).segment(name);
    return first?.segment ?? "";
  }
  return Array.from(name)[0] ?? "";
}
