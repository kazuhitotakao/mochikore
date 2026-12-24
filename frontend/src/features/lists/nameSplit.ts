// D-268：共同編集の行で、項目名の最後の1文字と頭文字の丸を同じ行に留めるために、名前を「最後の1文字」と「その前」に分ける。
// 絵文字や濁点を重ねた文字を途中で切らないよう、見た目の1文字で分ける
export function splitLastCharacter(name: string): [string, string] {
  const characters =
    typeof Intl.Segmenter === "function"
      ? Array.from(
          new Intl.Segmenter("ja", { granularity: "grapheme" }).segment(name),
          (part) => part.segment,
        )
      : Array.from(name);
  const last = characters.pop() ?? "";
  return [characters.join(""), last];
}
