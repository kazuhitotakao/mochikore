// D-187：一覧では短い件数を出し、読み上げとマウスを重ねたときに何の数かを伝える。
export function UncheckedItemsCount({ count }: { count: number }) {
  if (count === 0) return null;

  const label = `未チェック ${count}件`;
  return (
    <span
      title={label}
      className="shrink-0 whitespace-nowrap text-muted tabular-nums"
    >
      <span aria-hidden="true">{`${count}件`}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
