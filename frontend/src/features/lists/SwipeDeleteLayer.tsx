"use client";

import { AppLink } from "@/components/AppLink";
import { Icon, type IconName } from "@/components/Icon";
import type { RowSwipeTone } from "@/components/RowMenu";
import { SWIPE_ACTION_WIDTH, SWIPE_GAP } from "./useSwipeToDelete";

/** D-190：左にスワイプした行の右端に並べるボタン1つ。右端（最後）は長く引いて離したときの操作（削除など） */
export type SwipeAction = {
  key: string;
  // アイコンの下に出す短い言葉（4文字まで。「保存」「グループ」「削除」など）
  label: string;
  // 読み上げ（「Tシャツをよく使う項目に保存」など。見える言葉を含める）
  ariaLabel: string;
  icon: IconName;
  tone: RowSwipeTone;
  // 押したとき。行を閉じてから呼ぶ
  onSelect?: () => void;
  // 画面を移るボタン（リストを編集など）は href にする
  href?: string;
  disabled?: boolean;
};

// 地の色。並んだボタンを色でも見分けられるよう、隣どうしを違う色にする。削除・抜けるは赤
const TONE: Record<RowSwipeTone, string> = {
  brand: "bg-brand pressed:bg-press-brand",
  deep: "bg-brand-deep pressed:bg-press-brand",
  muted: "bg-muted pressed:brightness-90",
  danger: "bg-danger pressed:bg-press-danger",
};

type Props = {
  // 行の中身をずらしている間だけ出す（ずらしていないときは「…」のメニューを切らないよう、何も置かない）
  visible: boolean;
  // 開いて止まっているときだけ、キーボード・読み上げでも押せるようにする
  open: boolean;
  // 中身をずらしている幅（左へ引くと負の数）。見えている幅だけボタンを並べる
  offset: number;
  // 今離すと右端の操作をするところまで引いているか（useSwipeToDelete）
  longPull: boolean;
  // 指で引いている間か。離した後は、ボタンの幅を中身の動きと同じ速さで変える
  swiping: boolean;
  // ボタンをまとめた枠の角丸。行の中身と同じ丸みにする（カードは CARD_RADIUS）
  radiusClassName?: string;
  actions: readonly SwipeAction[];
  // ボタン1つの幅。ふつうは SWIPE_ACTION_WIDTH で、行に入らないときだけ狭める（fittedSwipeActionWidth、D-238）
  actionWidth?: number;
  // ボタンを押したとき、操作の前に行を閉じる（確認で「キャンセル」を押したときなどに、開いたまま残さない）
  onClose: () => void;
};

/**
 * D-105：左にスワイプした行の下に敷き、ずらした分だけ右端のボタンが見える。
 * D-190（利用者の指示）：指の端末では「…」を出さず、その操作をすべてアイコンと短い言葉のボタンにして並べる。
 * 開いて止まったときの幅より長く引くと、ボタンは見えている幅に合わせて広がり、長く引いて離すところまで来たら
 * 右端のボタン（削除など）だけを広げて、離すとその操作をすることを示す。
 * ボタンは中身の下に敷かず、中身が退いた所からすき間（SWIPE_GAP）を空けた幅だけに並べ、角丸の枠にまとめる
 * （中身の角丸の外にボタンの色がのぞき、境目が分かりにくくなるため。利用者の指示）。
 */
export function SwipeDeleteLayer({
  visible,
  open,
  offset,
  longPull,
  swiping,
  radiusClassName = "rounded-lg",
  actions,
  actionWidth = SWIPE_ACTION_WIDTH,
  onClose,
}: Props) {
  if (!visible) return null;

  return (
    // 押したときに並べ替えのドラッグを始めない（components/dragSensors）。
    // D-134：行をずらしている間に一覧の下の空きを押しても、閉じるだけにする（AddItemRow が data-swipe-layer を見る）
    <div
      data-no-drag
      data-swipe-layer
      className="absolute inset-0 flex justify-end"
    >
      <div
        className={`flex h-full overflow-hidden ${radiusClassName} ${swiping ? "" : "transition-[width] duration-200"}`}
        style={{ width: Math.max(0, -offset - SWIPE_GAP) }}
      >
        {actions.map((action, index) => {
          const last = index === actions.length - 1;
          // 長く引いたときは右端のボタンだけを見えている幅いっぱいに広げ、言葉を中身のすぐ右に寄せる
          const expanded = longPull && last;
          const className = `flex min-w-0 basis-0 flex-col justify-center overflow-hidden text-[0.6875rem] font-medium whitespace-nowrap text-white transition-[flex-grow,background-color] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white disabled:opacity-50 pressed:duration-0 ${expanded ? "items-start" : "items-center"} ${TONE[action.tone]}`;
          const style = { flexGrow: longPull && !last ? 0 : 1 };
          const content = (
            <span
              className="flex shrink-0 flex-col items-center gap-0.5"
              style={{ width: actionWidth }}
            >
              <Icon name={action.icon} className="size-5" />
              {action.label}
            </span>
          );
          return action.href ? (
            <AppLink
              key={action.key}
              href={action.href}
              prefetch={false}
              tabIndex={open ? 0 : -1}
              aria-hidden={!open}
              aria-label={action.ariaLabel}
              onClick={onClose}
              className={className}
              style={style}
            >
              {content}
            </AppLink>
          ) : (
            <button
              key={action.key}
              type="button"
              tabIndex={open ? 0 : -1}
              aria-hidden={!open}
              aria-label={action.ariaLabel}
              disabled={action.disabled}
              onClick={() => {
                onClose();
                action.onSelect?.();
              }}
              className={className}
              style={style}
            >
              {content}
            </button>
          );
        })}
      </div>
    </div>
  );
}
