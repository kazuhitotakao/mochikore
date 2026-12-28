import Image from "next/image";
import { Icon } from "./Icon";

// 画面ごとの丸の大きさ。sm はメンバーの一覧、md は自分のリスト一覧（SC-05）の右上（36px）、
// lg はアカウント設定（SC-12）
const SIZES = {
  sm: { className: "size-8", pixels: 32 },
  md: { className: "size-9", pixels: 36 },
  lg: { className: "size-18", pixels: 72 },
} as const;

type Props = {
  // API-58・70 の写真（data URL）。載せていなければ null で、人型を出す
  src: string | null;
  size: keyof typeof SIZES;
  // 読み上げる名前。隣の文字やリンクの名前で伝わるときは渡さず、読ませない
  label?: string;
};

/**
 * 本人・共同編集のメンバーの写真（F-38、D-128）。写真がなければ人型のアイコンを丸に入れる。
 */
export function Avatar({ src, size, label }: Props) {
  const { className, pixels } = SIZES[size];

  if (src) {
    return (
      // data URL なので、Next.js の画像の変換は通さない。
      // 利用者の報告：iPhone で長押しすると、丸く見せている写真が四角い枠で浮き上がる。写真は押すものではないので、
      // 指を受けず（リンクの中なら、押した分はリンクへ届く）、端末のプレビュー・保存のメニュー・選択も出さない
      <Image
        src={src}
        alt={label ?? ""}
        width={pixels}
        height={pixels}
        unoptimized
        className={`${className} pointer-events-none shrink-0 rounded-full border border-line-soft object-cover select-none [-webkit-touch-callout:none]`}
      />
    );
  }

  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`${className} flex shrink-0 overflow-hidden rounded-full bg-brand-soft text-brand/45`}
    >
      <Icon name="person" className="size-full" />
    </span>
  );
}
