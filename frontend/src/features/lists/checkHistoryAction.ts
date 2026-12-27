// D-283（利用者の指示）：チェックの履歴（SC-07-28）の行の「…」から選べる操作と、確認の文。

// cancel：チェックを取り消す（履歴を消して、項目のチェックも外す）。delete：履歴だけを消す（チェックは変えない）
export type CheckHistoryAction = "cancel" | "delete";

/**
 * 新しい順で index 番目の履歴の操作。いちばん新しい履歴で、項目が今チェック済みのときだけ「チェックを取り消す」。
 * チェックが外れている項目のいちばん新しい履歴と、それより前の履歴は「履歴を削除」
 */
export function checkHistoryAction(
  index: number,
  isChecked: boolean,
): CheckHistoryAction {
  return index === 0 && isChecked ? "cancel" : "delete";
}

type Confirm = {
  title: string;
  message: string[];
  caution: string;
  confirmLabel: string;
};

/**
 * 確認の文（共通5：操作名の見出し・何をするかの本文・補足・注意。実行のボタンは何をするかが分かる文言）。
 * dateLabel は行に出している日付（「2026/12/25（金）」）
 */
export function checkHistoryConfirm(
  action: CheckHistoryAction,
  dateLabel: string,
): Confirm {
  return action === "cancel"
    ? {
        title: "チェックの取り消し",
        message: [
          `${dateLabel}のチェックを取り消しますか？`,
          "履歴から削除し、項目を未チェックに戻します。",
        ],
        caution: "※ 取り消すと元に戻せません。",
        confirmLabel: "チェックを取り消す",
      }
    : {
        title: "履歴の削除",
        message: [
          `${dateLabel}の履歴を削除しますか？`,
          "項目は削除されません。",
        ],
        caution: "※ 削除すると元に戻せません。",
        confirmLabel: "削除する",
      };
}

// 「チェックを取り消す」を送ったのに、項目がチェック済みのまま返ってきたときの知らせ
export const NEWER_CHECK_MESSAGE =
  "新しいチェックがあるため、チェックは外していません。";

/**
 * 画面が古く、ほかの端末・メンバーが後からチェックしていた取り消しか。
 * Laravel は選んだ履歴だけを消し、後からのチェックは外さない。確認の文（未チェックに戻します）と結果が違うので知らせる
 */
export function keptNewerCheck(
  action: CheckHistoryAction,
  isCheckedAfter: boolean,
): boolean {
  return action === "cancel" && isCheckedAfter;
}
