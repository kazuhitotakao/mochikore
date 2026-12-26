// D-122・D-244・D-264：項目の行に出す前回のチェック（「今日」「2日前」）。日付は日本時間で数える（D-89）

const TOKYO_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

type DayParts = { year: number; month: number; day: number };

function tokyoDay(date: Date): DayParts {
  const parts = TOKYO_PARTS.formatToParts(date);
  const pick = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: pick("year"), month: pick("month"), day: pick("day") };
}

/**
 * 日本時間の今日を「2026-11-25」の形で返す。日付が変わったかを比べるのに使う。
 */
export function tokyoDayKey(date: Date): string {
  const { year, month, day } = tokyoDay(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * 次に日本時間の日付が変わるまでのミリ秒。日本は夏時間がないので、UTC+9 の0時までを数える。
 */
export function msUntilNextTokyoDay(now: Date): number {
  const TOKYO_OFFSET_MS = 9 * 60 * 60 * 1000;
  const DAY_MS = 24 * 60 * 60 * 1000;
  return DAY_MS - ((now.getTime() + TOKYO_OFFSET_MS) % DAY_MS);
}

/**
 * 最後のチェックから今日までの日数（日本時間の日付で数える）。今日なら0。
 * 端末の時計がずれていて先の日付になったときも、今日（0）にする
 */
export function daysSinceChecked(
  lastCheckedAt: string,
  // 日本時間の今日（tokyoDayKey の形）
  todayKey: string,
): number {
  const checked = tokyoDay(new Date(lastCheckedAt));
  const [year, month, day] = todayKey.split("-").map(Number);
  const days = Math.round(
    (Date.UTC(year, month - 1, day) -
      Date.UTC(checked.year, checked.month - 1, checked.day)) /
      86_400_000,
  );
  return Math.max(days, 0);
}

/**
 * 「今日」か「2日前」。D-244（利用者の指示）：日付そのものは出さない。チェックしたことがなければ null。
 */
export function lastChecked(
  lastCheckedAt: string | null,
  // 日本時間の今日（tokyoDayKey の形）
  todayKey: string,
): string | null {
  if (lastCheckedAt === null) return null;

  const days = daysSinceChecked(lastCheckedAt, todayKey);
  return days === 0 ? "今日" : `${days}日前`;
}

/**
 * D-136：「11/29」の形の日付（日本時間）。今年でなければ「2025/11/29」と年も出す。公開内容の日付に使う。
 */
export function tokyoDateLabel(date: Date, now: Date): string {
  const target = tokyoDay(date);
  return target.year === tokyoDay(now).year
    ? `${target.month}/${target.day}`
    : `${target.year}/${target.month}/${target.day}`;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/**
 * D-249：チェックの履歴の日付。「2026/12/09（水）」の形（日本時間）で、時刻は出さない。
 * 利用者の指示で、今年の分もいつも年を出す（年をまたいだ履歴も同じ形で並ぶ）。
 * リスト一覧（SC-05）の日付と同じく月日を2桁にそろえ、曜日の位置を縦にそろえる
 */
export function checkHistoryDateLabel(checkedAt: string): string {
  const { year, month, day } = tokyoDay(new Date(checkedAt));
  const weekday =
    WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  const twoDigits = (value: number) => String(value).padStart(2, "0");
  return `${year}/${twoDigits(month)}/${twoDigits(day)}（${weekday}）`;
}
