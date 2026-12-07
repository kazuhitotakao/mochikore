import type { ReactNode } from "react";

type Props = {
  title: string;
  // 入力欄の名前として見出しを使うとき（aria-labelledby）に渡す
  titleId?: string;
  value?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
};

// SC-12：設定項目の見た目をそろえる（D-73）
export function SettingRow({ title, titleId, value, action, children }: Props) {
  return (
    <section className="flex flex-col gap-1 px-4 py-4">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 id={titleId} className="font-bold">
            {title}
          </h2>
          {value}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const SETTING_ACTION = "shrink-0 btn-outline btn-sm tap-target";
