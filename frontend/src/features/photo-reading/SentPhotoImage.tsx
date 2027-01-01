import Image from "next/image";
import type { SentPhoto } from "./readingPhoto";

type Props = {
  photo: SentPhoto;
  // 読み上げる名前。隣の文字や囲む枠の名前で伝わるときは渡さず、読ませない
  label?: string;
  className: string;
};

/** 送った写真（SC-22-3〜5）。data URL なので、Next.js の画像の変換は通さない（写真の設定の Avatar と同じ） */
export function SentPhotoImage({ photo, label, className }: Props) {
  return (
    <Image
      src={photo.src}
      alt={label ?? ""}
      width={photo.width}
      height={photo.height}
      unoptimized
      className={className}
    />
  );
}
