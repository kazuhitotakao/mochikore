type Props = {
  // 持ち物のチェック欄から読み上げに使う
  id?: string;
  error: string;
  // 「もう一度追加」（D-149）・「もう一度保存」（D-150）
  retryLabel: string;
  onRetry: () => void;
  onDiscard: () => void;
};

/**
 * D-149・D-150：保存できなかった行の下に出す、理由と「もう一度…」「取り消す」。
 * 欄に関係しないエラーと同じく行の下に出し（D-145）、名前と左端をそろえる。押しても並べ替えを始めない
 */
export function SaveFailedNotice({
  id,
  error,
  retryLabel,
  onRetry,
  onDiscard,
}: Props) {
  return (
    <div
      data-no-drag
      className="flex flex-col gap-1 pb-2 pl-7 large:pl-8 xlarge:pl-9"
    >
      <p id={id} role="alert" className="text-sm text-danger">
        {error}
      </p>
      <div className="flex gap-6">
        <button
          type="button"
          onClick={onRetry}
          className="tap-target text-sm text-link"
        >
          {retryLabel}
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="tap-target text-sm text-muted underline underline-offset-[0.2em] press-text"
        >
          取り消す
        </button>
      </div>
    </div>
  );
}
