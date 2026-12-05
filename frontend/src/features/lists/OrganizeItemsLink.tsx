import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";

type Props = {
  href: string;
  // 並べ替えなどの自動保存の間は押せなくする（保存が終わる前の内容で整理画面を開かないよう、D-56）
  disabled?: boolean;
};

// 画面下の「よく使う項目から追加」・「先頭へ」と同じ控えめな形。見える高さは32pxで、押せる範囲は44px（tap-target、D-73）
const BASE =
  "tap-target flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-line-soft bg-sunken px-3 text-sm whitespace-nowrap text-muted";

/**
 * D-184（利用者の指示）：リストの内容（SC-07）のリスト名の右に置く「項目を整理」。押すとグループ整理（SC-09）を開く。
 * 「…」の中の「グループを整理」から移し、名前を変えた。SC-09 は骨組みがなく出るまで待つので、
 * 画面を移るリンク（AppLink）にして、押した色を SC-09 が出るまで残す（共通12・D-151）
 */
export function OrganizeItemsLink({ href, disabled = false }: Props) {
  const content = (
    <>
      {/* Noto Sans JP の文字は行の中央より少し下に描かれるので、アイコンを0.5px下げて文字と中心をそろえる */}
      <Icon name="group" className="size-4 translate-y-[0.5px] text-brand" />
      項目を整理
    </>
  );
  if (disabled) {
    return (
      <button type="button" disabled className={`${BASE} opacity-50`}>
        {content}
      </button>
    );
  }
  return (
    <AppLink
      href={href}
      prefetch={false}
      className={`${BASE} press hover:border-line hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
    >
      {content}
    </AppLink>
  );
}
