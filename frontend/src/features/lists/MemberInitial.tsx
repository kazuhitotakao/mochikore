import type { MemberName } from "@/types/api";
import { memberColorClass, memberInitial } from "./memberColor";

type Props = {
  member: MemberName;
  // 丸と頭文字の大きさ（文字の大きさ 小・中・大に合わせて、使う側で決める）
  className?: string;
};

/**
 * D-266（利用者が案から選んだ）：共同編集の表示名に添える丸。表示名の頭文字を、人ごとの色で出す。
 * 表示名をすぐ横に出して使う（色と頭文字だけで人を示さない）ので、読み上げには出さない
 */
export function MemberInitial({ member, className = "" }: Props) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full leading-none font-bold ${memberColorClass(member.color)} ${className}`}
    >
      {memberInitial(member.display_name)}
    </span>
  );
}
