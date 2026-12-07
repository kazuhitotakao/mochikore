import { Icon } from "@/components/Icon";

type Props = {
  // D-158（利用者の指示）：まとめ表示（SC-20）のリストの見出しでは、名前の幅を空けるため地球のアイコンだけの丸にする
  // （共同編集・招待中の印と同じ形、D-154）。読み上げとマウスを重ねたときは「公開あり」
  compact?: boolean;
};

/**
 * D-73（利用者の指示）：公開内容があるリストに付ける「公開あり」の印。自分のリスト一覧（SC-05）と
 * リストの内容（SC-07）で同じ見た目にする。非公開はふつうの状態なので、印を出さない。
 */
export function PublicBadge({ compact = false }: Props) {
  if (compact) {
    return (
      <span title="公開あり" className="tag size-6 shrink-0 justify-center p-0">
        <Icon name="public" className="size-3.5" />
        <span className="sr-only">公開あり</span>
      </span>
    );
  }
  return (
    <span className="tag gap-1">
      <Icon name="public" className="size-3.5" />
      公開あり
    </span>
  );
}
