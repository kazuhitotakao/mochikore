import { Icon } from "@/components/Icon";

type Props = {
  // 同じ画面に2つ出ても選択が混ざらないよう、呼ぶ側で useId の値を渡す
  name: string;
  isPrivate: boolean;
  // グループの数の上限（みんなで共有・自分だけで別々に20個、D-236）に達した方は選べない
  sharedDisabled?: boolean;
  privateDisabled?: boolean;
  onChange: (isPrivate: boolean) => void;
};

const OPTIONS = [
  {
    value: false,
    label: "みんなで共有",
    description: "メンバー全員に表示",
  },
  {
    value: true,
    label: "自分だけ",
    description: "ほかのメンバーには表示しない",
  },
] as const;

/**
 * D-236：共同編集のリストのグループを、みんなで共有にするか自分だけにするかを選ぶ欄。グループ整理（SC-09）の
 * 追加・編集のダイアログで、グループの種類（CheckModeField）の下に出す。選んだだけでは保存しない。
 */
export function PrivacyField({
  name,
  isPrivate,
  sharedDisabled = false,
  privateDisabled = false,
  onChange,
}: Props) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 font-bold">共有の設定</legend>
      {OPTIONS.map((option) => {
        const disabled = option.value ? privateDisabled : sharedDisabled;
        return (
          // 指で押しやすいよう、行全体を押せる範囲にする（44px以上、D-73）
          <label
            key={String(option.value)}
            className={`flex min-h-11 items-center gap-3 rounded-lg px-1 ${disabled ? "opacity-50" : "press"}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value ? "private" : "shared"}
              checked={isPrivate === option.value}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="size-5 shrink-0"
            />
            <span className="flex min-w-0 flex-col">
              {/* 自分だけには、SC-07・SC-09 の見出しと同じ鍵の印を添え、印の意味が分かるようにする */}
              <span className="flex items-center gap-1">
                {option.label}
                {option.value && (
                  <Icon name="lock" className="size-4 text-muted" />
                )}
              </span>
              <span className="text-sm text-muted">{option.description}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
