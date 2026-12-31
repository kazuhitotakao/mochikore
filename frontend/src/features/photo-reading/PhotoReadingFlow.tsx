"use client";

import { useEffect, useState, type RefObject } from "react";
import { focusMenuButton, useInputModality } from "@/components/menuFocus";
import { photoErrorMessage } from "@/lib/photoFile";
import { PhotoCropDialog } from "./PhotoCropDialog";
import { PhotoSourceDialog } from "./PhotoSourceDialog";
import { exportReadingPhoto, type PhotoCrop } from "./readingPhoto";
import { useBackToClose } from "./useBackToClose";

// SC-22-12
const UNAVAILABLE_MESSAGE = "写真の読み取りは今使えません。";

type Props = {
  // 最初の面（SC-22-1）の見出し。「写真から作成」（SC-06 から）・「写真から追加」（SC-08 から）
  title: string;
  // 開いた入口のボタン。閉じたらカーソルを戻す
  entrance: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/**
 * SC-22 写真から作成・追加（F-53、D-306）。写真を選び（SC-22-1）、読み取る所を決める（SC-22-2）。
 * 開いている間だけ置き、閉じたら親が外す。写真は useState だけに持ち、localStorage・Cache Storage に入れない（D-306）。
 * ListForm などの <form> の外に置く（中に置くと、この中の入力欄の Enter で後ろのフォームまで送られる）
 */
export function PhotoReadingFlow({ title, entrance, onClose }: Props) {
  const [crop, setCrop] = useState<PhotoCrop | null>(null);
  const [choosing, setChoosing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const removeHistory = useBackToClose(crop !== null, onClose);

  // D-297：SC-22-2 を開いた元のボタンは SC-22-1 と一緒に消えているので、閉じたら入口へカーソルを戻す。
  // 指・マウスで閉じたときは動かさない（D-189）
  useInputModality();
  useEffect(() => {
    const button = entrance.current;
    return () => focusMenuButton(button);
  }, [entrance]);

  function close() {
    removeHistory();
    onClose();
  }

  // 読み取るAPI（API-99）はまだないので、送る写真を作れることだけを確かめ、使えないときの文言を出す（D-305）
  function read(target: PhotoCrop) {
    try {
      exportReadingPhoto(target);
      setError(UNAVAILABLE_MESSAGE);
    } catch (failure) {
      setError(photoErrorMessage(failure));
    }
  }

  return (
    <>
      {crop && (
        <PhotoCropDialog
          crop={crop}
          onCropChange={setCrop}
          error={error}
          onClose={close}
          onChooseAgain={() => setChoosing(true)}
          onRead={() => read(crop)}
        />
      )}
      {choosing && (
        <PhotoSourceDialog
          title={title}
          // 「選び直す」から開いて選ばずに閉じたら、今の写真と枠に戻る
          onClose={crop ? () => setChoosing(false) : close}
          onChosen={(chosen) => {
            setCrop(chosen);
            setChoosing(false);
            setError(null);
          }}
        />
      )}
    </>
  );
}
