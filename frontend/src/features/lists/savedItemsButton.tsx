import { Icon } from "@/components/Icon";

// SC-07-5・D-134（利用者の指示）：「よく使う項目から追加」のボタンの形。補助の操作なので、ボタンと分かる程度に控えめにする。
// 少し沈んだ地と薄い枠の丸い形にし、文字は控えめな色、しおりだけ緑にする。見た目は32pxで、押せる範囲は tap-target で44px。
// SC-07 の下の帯、まとめ表示（SC-20）の各リストの下、分割表示の下の帯（D-233）で同じ形にする。
// D-252（利用者が案から選んだ）：「非表示」のボタン（HiddenEntriesButton）も同じ形にする
export const SAVED_ITEMS_BUTTON_CLASS =
  "tap-target flex min-h-8 items-center gap-1.5 rounded-full border border-line-soft bg-sunken px-3 text-sm text-muted press hover:border-line hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/**
 * 「よく使う項目から追加」のボタンの中身（しおりのアイコンと文字）。
 * D-252（利用者が案から選んだ）：帯に「先頭へ」「非表示」と並べても幅320pxで収まるよう、見える文字は「よく使う項目」にする
 * （しおりの＋で足すものと分かる）。読み上げは、ボタンの側で「よく使う項目から追加」にする
 */
export function SavedItemsButtonLabel() {
  return (
    <>
      {/* Noto Sans JP の文字は行の中央より少し下に描かれるので、アイコンを0.5px下げて文字と中心をそろえる（利用者の指示） */}
      <Icon
        name="saved-add"
        className="size-4 translate-y-[0.5px] text-brand"
      />
      よく使う項目
    </>
  );
}
