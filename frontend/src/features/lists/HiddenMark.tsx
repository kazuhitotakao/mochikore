import { Icon } from "@/components/Icon";

/**
 * D-285：隠した項目（隠したグループの中の項目も、D-293）の印。SC-08「いつもの」の行と追加欄の候補で、名前の文字の後ろに
 * 続けて置く（長い名前が折り返しても、最後の文字の横に付く）。下の帯の「隠した項目・グループ」と同じ目に斜線の形を、
 * 文字に合わせた大きさで控えめな色にする。読み上げは「（隠した項目）」
 */
export function HiddenMark() {
  return (
    <>
      <Icon
        name="eye-off"
        className="ml-1 inline size-[0.9em] align-[-0.1em] text-muted"
      />
      <span className="sr-only">（隠した項目）</span>
    </>
  );
}
