import type { PackingListSummary } from "@/types/api";
import { currentRevision, nextRevision } from "./memoryRevision";

// D-148：一覧を使い回すときも、共有・公開の操作が成功した後の状態をカードに出す。リンクは覚えない。
type Remembered<T> = Map<number, { value: T; revision: number }>;
const publications: Remembered<number | null> = new Map();
const shareLinks: Remembered<boolean> = new Map();
const memberCounts: Remembered<number> = new Map();
const invitations: Remembered<boolean> = new Map();

export function rememberPublishedList(
  listId: number,
  publicId: number | null,
): void {
  publications.set(listId, { value: publicId, revision: nextRevision() });
}

export function rememberShareLink(listId: number, exists: boolean): void {
  shareLinks.set(listId, { value: exists, revision: nextRevision() });
}

export function rememberMemberCount(listId: number, count: number): void {
  memberCounts.set(listId, { value: count, revision: nextRevision() });
}

export function rememberInvitation(listId: number, exists: boolean): void {
  invitations.set(listId, { value: exists, revision: nextRevision() });
}

export function rememberRemovedPublication(publicId: number): void {
  for (const [listId, entry] of publications) {
    if (entry.value === publicId) {
      publications.set(listId, { value: null, revision: nextRevision() });
      return;
    }
  }
}

export function rememberListPublications(
  lists: PackingListSummary[],
  readRevision = currentRevision(),
): void {
  for (const list of lists) {
    if (!list.is_owner) continue;
    rememberRead(publications, list.id, list.public_list_id, readRevision);
    rememberRead(
      shareLinks,
      list.id,
      list.has_share_link ?? false,
      readRevision,
    );
    rememberRead(memberCounts, list.id, list.member_count, readRevision);
    rememberRead(invitations, list.id, list.is_inviting, readRevision);
  }
}

export function withRememberedPublication(
  list: PackingListSummary,
): PackingListSummary {
  if (!list.is_owner) return list;
  const publication = publications.get(list.id);
  const publicId = publication ? publication.value : list.public_list_id;
  const hasShareLink = shareLinks.get(list.id)?.value ?? list.has_share_link;
  const memberCount = memberCounts.get(list.id)?.value ?? list.member_count;
  const isInviting = invitations.get(list.id)?.value ?? list.is_inviting;
  if (
    publicId === list.public_list_id &&
    hasShareLink === list.has_share_link &&
    memberCount === list.member_count &&
    isInviting === list.is_inviting
  ) {
    return list;
  }
  return {
    ...list,
    is_public: publicId !== null,
    public_list_id: publicId,
    has_share_link: hasShareLink,
    member_count: memberCount,
    is_inviting: isInviting,
  };
}

function rememberRead<T>(
  known: Remembered<T>,
  id: number,
  value: T,
  readRevision: number,
) {
  // 読み始めてから成功した操作を、先に読み始めた状態で上書きしない。
  if ((known.get(id)?.revision ?? 0) <= readRevision) {
    known.set(id, { value, revision: readRevision });
  }
}
