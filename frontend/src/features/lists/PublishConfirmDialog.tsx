import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { PublishList } from "./usePublishList";

const PUBLISH_MESSAGE =
  "今のリスト名・説明・カテゴリー・グループ・項目・メモを公開します。誰でも見られ、メール認証を済ませた人はコピーできます。元のリストを編集・削除しても、公開した内容は残ります。";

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
      message={PUBLISH_MESSAGE}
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
