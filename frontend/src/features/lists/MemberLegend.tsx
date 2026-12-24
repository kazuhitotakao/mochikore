import type { MemberName } from "@/types/api";
import { MemberInitial } from "./MemberInitial";

type Props = {
  // 所有者が先、あとは参加した順（API-07 の members）。自分も入る
  members: readonly MemberName[];
  className?: string;
};

/**
 * D-268（利用者の指示）：共同編集のリストで、リスト名の下に並べるメンバー（頭文字の丸と表示名）。
 * 項目の行は丸だけなので、どの色・頭文字が誰かをここで見分ける。収まらなければ折り返す。
 * 丸の大きさは項目の行の丸（MemberMark）とそろえる
 */
export function MemberLegend({ members, className = "" }: Props) {
  if (members.length === 0) return null;
  return (
    <ul
      aria-label="メンバー"
      className={`flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted large:text-base ${className}`}
    >
      {members.map((member, index) => (
        // 利用者のIDは届かない（D-119）ので、並びの番号で見分ける
        <li key={index} className="flex min-w-0 items-center gap-1.5">
          <MemberInitial
            member={member}
            className="size-4.5 text-[0.6875rem] large:size-5 large:text-xs"
          />
          <span className="min-w-0 wrap-break-word">{member.display_name}</span>
        </li>
      ))}
    </ul>
  );
}
