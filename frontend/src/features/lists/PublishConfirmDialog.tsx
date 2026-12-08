import { useId } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { PublishList } from "./usePublishList";

export function PublishConfirmDialog({
  publication,
  onCancel,
}: {
  publication: PublishList;
  onCancel: () => void;
}) {
  const refreshing = publication.confirming === "refresh";
  const displayNameHintId = useId();
  return (
    <ConfirmDialog
      open={publication.confirming !== null}
      title={refreshing ? "公開内容を更新" : "一般公開"}
      message={
        refreshing
          ? "今のリストの内容で公開内容を置き換えますか？"
          : [
              "現在のリスト内容を公開します。",
              "誰でも閲覧でき、メール認証済みのユーザーは自分用にコピーできます。",
            ]
      }
      caution={
        refreshing
          ? "※ 公開URLは変わりません。"
          : "※ 元のリストを編集・削除しても、公開リストはそのまま残ります。"
      }
      confirmLabel={refreshing ? "更新する" : "公開する"}
      cancelLabel="キャンセル"
      busy={publication.sending}
      error={publication.dialogError}
      onConfirm={publication.confirmPublish}
      onCancel={() => {
        publication.cancelPublish();
        onCancel();
      }}
    >
      {!refreshing && (
        <div className="mt-4">
          <label className="tap-target flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={publication.showDisplayName}
              disabled={publication.sending}
              aria-describedby={displayNameHintId}
              onChange={(event) =>
                publication.setShowDisplayName(event.target.checked)
              }
            />
            表示名を公開する
          </label>
          <p id={displayNameHintId} className="text-sm text-muted">
            オンにすると、今の表示名を誰でも見られます。名前を変えると公開リストにも反映されます。
          </p>
        </div>
      )}
    </ConfirmDialog>
  );
}

// SC-06-8・SC-07-2：運営により非公開になったリストは、本人も公開に戻せない（F-08・D-48）
export function ModeratedNotice({ id }: { id: string }) {
  return (
    <p id={id} className="text-sm text-muted">
      このリストは運営により非公開になっています。 お問い合わせ：
      <a href="mailto:simasyamu@gmail.com" className="text-link tap-target">
        simasyamu@gmail.com
      </a>
    </p>
  );
}
