import { AppLink } from "@/components/AppLink";
import { Icon } from "@/components/Icon";

type Props = {
  href: string;
  // 並べ替えなどの自動保存の間は押せなくする（保存が終わる前の内容で整理画面を開かないよう、D-56）
  disabled?: boolean;
};

const LABEL = "項目を整理";

// すぐ右の「…」と同じ形（44px四方・薄い灰色・押すと生成り色の地）にそろえる（D-73・D-162）
const BASE =
  "flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted";

/**
 * D-184（利用者が案から選んだ）：リストの内容（SC-07）の「←」の行の右端、「…」のすぐ左に置く「項目を整理」。
 * 押すとグループ整理（SC-09）を開く。「…」の中の「グループを整理」から移して名前を変えた。
 * リスト名の幅を減らさず、スクロールしても上に残る行（D-154）から押せるよう、文字を出さずフォルダのアイコンだけにする。
 * 名前は読み上げと、マウスを重ねたとき（title）に出す。SC-09 は骨組みがなく出るまで待つので、
 * 画面を移るリンク（AppLink）にして、押した色を SC-09 が出るまで残す（共通12・D-151）
 */
export function OrganizeItemsLink({ href, disabled = false }: Props) {
  if (disabled) {
    return (
      <button
        type="button"
        disabled
        aria-label={LABEL}
        title={LABEL}
        className={`${BASE} opacity-50`}
      >
        <Icon name="group" />
      </button>
    );
  }
  return (
    <AppLink
      href={href}
      prefetch={false}
      aria-label={LABEL}
      title={LABEL}
      className={`${BASE} press hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
    >
      <Icon name="group" />
    </AppLink>
  );
}
