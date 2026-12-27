import { Icon } from "@/components/Icon";

/**
 * D-285：非表示にした項目の印。SC-08「いつもの」の行と追加欄の候補で、名前の文字の後ろに続けて置く
 * （長い名前が折り返しても、最後の文字の横に付く）。下の帯の「非表示」と同じ目に斜線の形を、文字に合わせた大きさで
 * 控えめな色にする。読み上げは「（非表示）」
 */
export function HiddenMark() {
  return (
    <>
      <Icon
        name="eye-off"
        className="ml-1 inline size-[0.9em] align-[-0.1em] text-muted"
      />
      <span className="sr-only">（非表示）</span>
    </>
  );
}
