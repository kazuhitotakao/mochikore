import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { PublishList } from "./usePublishList";

export function PublishConfirmDialog({
  publication,
  onCancel,
}: {
  publication: PublishList;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={publication.confirming}
      title="リストを公開しますか？"
      message={[
        "現在のリスト内容を公開します。",
        "誰でも閲覧でき、メール認証済みのユーザーは自分用にコピーできます。",
      ]}
      caution="※ 元のリストを編集・削除しても、公開リストはそのまま残ります。"
      confirmLabel="公開する"
      cancelLabel="キャンセル"
      busy={publication.sending}
      error={publication.dialogError}
      onConfirm={publication.confirmPublish}
      onCancel={() => {
        publication.cancelPublish();
        onCancel();
      }}
    />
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
