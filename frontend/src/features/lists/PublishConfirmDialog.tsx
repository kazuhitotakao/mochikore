import { useEffect, useRef, useState, type RefObject } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon } from "@/components/Icon";
import { focusMenuButton, useInputModality } from "@/components/menuFocus";
import { TagPicker } from "./TagPicker";
import { prefetchTagSuggestions } from "./tagSuggestions";
import { TAG_MAX_COUNT, tagLabel } from "./tags";
import type { PublishList } from "./usePublishList";

export function PublishConfirmDialog({
  publication,
  onCancel,
}: {
  publication: PublishList;
  onCancel: () => void;
}) {
  const refreshing = publication.confirming === "refresh";
  // D-82：「タグを選択」を開いているか。確認のダイアログの上に重ねて開く
  const [pickingTags, setPickingTags] = useState(false);
  // D-189：「タグを選択」を閉じたら、開いた「›」へカーソルを戻す（キーボードで操作していたときだけ）。
  // 開いている間は確認のダイアログに触れないので、閉じて消えた後に移す
  useInputModality();
  const opener = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef(false);
  useEffect(() => {
    if (wasPicking.current && !pickingTags) focusMenuButton(opener.current);
    wasPicking.current = pickingTags;
  }, [pickingTags]);
  // D-267：一般公開の確認を開いたら、「タグを選択」のおすすめを読んでおく（開いたときに一覧を動かさないため）
  const publishing = publication.confirming === "publish";
  const { categoryId } = publication;
  useEffect(() => {
    if (publishing) prefetchTagSuggestions(categoryId);
  }, [publishing, categoryId]);
  return (
    <>
      <ConfirmDialog
        open={publication.confirming !== null}
        title={refreshing ? "公開内容を更新" : "一般公開"}
        message={
          refreshing
            ? "今のリストの内容で公開内容を置き換えますか？"
            : // 利用者の指示：説明を減らす。コピーできること・いいねの数を見る場所（D-204）は書かない
              "今のリストの内容を、誰でも見られるように公開します。"
        }
        caution={
          refreshing
            ? "※ 公開URLは変わりません。"
            : "※ 元のリストを編集・削除しても、公開リストは残ります。"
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
                onChange={(event) =>
                  publication.setShowDisplayName(event.target.checked)
                }
              />
              表示名を公開する
            </label>
            <TagField
              tags={publication.tags}
              disabled={publication.sending}
              openerRef={opener}
              onAdd={() => setPickingTags(true)}
              onRemove={(name) =>
                publication.setTags(
                  publication.tags.filter((tag) => tag !== name),
                )
              }
            />
          </div>
        )}
      </ConfirmDialog>
      {/* 確認のダイアログの外に置き、閉じる・Esc・外枠の操作が確認のダイアログへ届かないようにする */}
      {pickingTags && publication.confirming === "publish" && (
        <TagPicker
          categoryId={publication.categoryId}
          initial={publication.tags}
          onDone={(tags) => {
            publication.setTags(tags);
            setPickingTags(false);
          }}
          onClose={() => setPickingTags(false)}
        />
      )}
    </>
  );
}

/**
 * D-82：一般公開の確認（SC-07-4）の「タグ（任意）」。入力欄の形の枠に選んだタグ（× で外す）を並べ、右に選んだ数。
 * おすすめはここに並べず、枠を押して「タグを選択」の画面を開く。タグは「公開する」を押したときに保存する。
 */
function TagField({
  tags,
  disabled,
  openerRef,
  onAdd,
  onRemove,
}: {
  tags: string[];
  disabled: boolean;
  openerRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
  onRemove: (name: string) => void;
}) {
  return (
    <div role="group" aria-labelledby="publish-tags-label" className="mt-4">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span id="publish-tags-label" className="font-bold">
          タグ（任意）
        </span>
        <span className="text-sm text-muted">
          {tags.length}/{TAG_MAX_COUNT}
        </span>
      </div>
      {/* 利用者が案から選んだ：ほかの入力欄と同じ枠の中に選んだタグを並べ、枠を押すと「タグを選択」を開く。
          枠いっぱいに広げた「›」のボタンが押すのを受け、札（×で外す）だけをその上に重ねる（ボタンの中にボタンを入れないため） */}
      <div className="field relative flex min-h-11 items-center gap-2 py-1.5 pr-2 has-[[data-open-tags]:active:not(:disabled)]:bg-sand">
        {tags.length === 0 ? (
          <span className="min-w-0 flex-1 text-faint">タグを選ぶ</span>
        ) : (
          <ul className="pointer-events-none relative z-10 flex min-w-0 flex-1 flex-wrap gap-2">
            {tags.map((name) => (
              <li key={name} className="max-w-full min-w-0">
                <button
                  type="button"
                  aria-label={`「${tagLabel(name)}」を外す`}
                  onClick={() => onRemove(name)}
                  disabled={disabled}
                  className="pointer-events-auto tag-token tap-target press-soft"
                >
                  {tagLabel(name)}
                  <Icon name="close" className="size-4 text-brand" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          ref={openerRef}
          type="button"
          data-open-tags
          onClick={onAdd}
          disabled={disabled}
          aria-label="タグを選ぶ"
          className="flex size-8 shrink-0 items-center justify-center text-muted after:absolute after:inset-0 after:content-['']"
        >
          <Icon name="chevron" className="size-5 -rotate-90" />
        </button>
      </div>
    </div>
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
