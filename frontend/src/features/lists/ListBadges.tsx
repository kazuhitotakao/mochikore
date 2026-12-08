import type { ListStatus } from "@/lib/openingTitle";
import { CollaborativeBadge, InvitingBadge } from "./CollaborativeBadge";
import { PublicBadge } from "./PublicBadge";

/** D-73・D-148：一覧、見出しと読み込み中の画面で、カテゴリーと状態の印を同じ順に並べる。 */
export function ListBadges({
  category,
  isPublic,
  hasShareLink,
  isCollaborating,
  isInviting,
}: ListStatus & { category?: string }) {
  return (
    <>
      {category && <span className="tag-category">{category}</span>}
      {isPublic && <PublicBadge />}
      {hasShareLink && <PublicBadge mode="limited" />}
      {isCollaborating ? (
        <CollaborativeBadge />
      ) : (
        isInviting && <InvitingBadge />
      )}
    </>
  );
}
