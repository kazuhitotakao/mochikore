"use client";

import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  type Active,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Over,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { getEventCoordinates } from "@dnd-kit/utilities";
import { AppLink } from "@/components/AppLink";
import { BackLink } from "@/components/BackLink";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Icon } from "@/components/Icon";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { listPagePath } from "@/features/combined-views/returnPath";
import {
  clientApi,
  mutationSnapshot,
  onMutationsSettled,
} from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { SaveGroupDialog } from "@/features/saved-items/SaveGroupDialog";
import { SaveItemDialog } from "@/features/saved-items/SaveItemDialog";
import { SavedItemPanel } from "@/features/saved-items/SavedItemPanel";
import type { TargetList } from "@/features/photo-reading/reviewMarks";
import {
  photoAddedNotice,
  restockOf,
  reuseNotice,
  splitReturned,
  usualShopping,
} from "@/features/saved-items/usualShopping";
import type {
  BulkAddResult,
  Category,
  GroupToItemResult,
  ItemToGroupResult,
  InviteLink,
  ItemDeleteResult,
  ItemTransferResult,
  PackingListDetail,
  PackingListGroup,
  PackingListItem,
  PasteItemsResult,
  ReopenedGroup,
  ReusedItem,
  UndoReuseResult,
  UnhideItemsResult,
} from "@/types/api";
import { PasteItemsDialog } from "./PasteItemsDialog";
import { asOneLine } from "./pasteText";
import type { RealtimeConfig } from "@/lib/realtime/types";
import { useReusedRender } from "@/lib/pageReuse";
import { scrollToTop, useScrolledDown } from "@/lib/scrollToTop";
import { saveOffline } from "@/lib/offlineContents";
import {
  OFFLINE_READ_TIMEOUT_MS,
  type OfflineReading,
} from "@/lib/offlineReading";
import { useHydrating } from "@/lib/useHydrating";
import { useTypingOnTouch } from "@/lib/useTypingOnTouch";
import { rememberOpeningTitle } from "@/lib/openingTitle";
import { AddItemRow, type AddItemRowHandle } from "./AddItemRow";
import {
  discardUnsavedItem,
  retryUnsavedItem,
  savedAnchorId,
  useUnsavedItems,
  type InlineAddition,
  type UnsavedItem,
} from "./unsavedItems";
import { UnsavedItemRow } from "./UnsavedItemRow";
import { AnimatedItemList } from "./AnimatedItemList";
import { clearCarriedNotice, peekCarriedNotice } from "./carriedNotice";
import { GroupSection, UngroupedAboveSection } from "./GroupSection";
import {
  arrangeUngrouped,
  listSections,
  moveGroupBlock,
  shownAnchors,
  withGroupsReleased,
  withItemTurnedIntoGroup,
  withShownPlaces,
  type SortBlock,
} from "./ungroupedPlacement";
import type { HiddenEntry, HiddenSection } from "./hiddenEntries";
import { HiddenEntriesButton } from "./HiddenEntriesButton";
import {
  reusableItems,
  shownContents,
  withGroupHiddenAgain,
  withGroupsReopened,
  withOthersHidden,
  withOthersShown,
} from "./shownContents";
import {
  forgetReopenedGroup,
  forgetReuse,
  isReuseUndone,
  rememberReuses,
  reopenedGroupOf,
  undoReuseBody,
  UNDO_REUSE_REFUSED_MESSAGE,
} from "./undoableReuses";
import { unsentGroupItems, unsentGroupItemsNotes } from "./unsentGroupItems";
import {
  rememberInvitation,
  rememberMemberCount,
  rememberPublishedList,
  rememberShareLink,
} from "./listPublications";
import { lastSeenList, rememberList, snapshotKey } from "./listSnapshot";
import { ItemRow, itemCheckboxId } from "./ItemRow";
import { CheckHistoryDialog } from "./CheckHistoryDialog";
import {
  bulkDeleteErrorMessage,
  isNotFound,
  itemAdditionLimitMessage,
  itemErrorMessage,
} from "./itemErrors";
import {
  checkedLocally,
  keepsCheckRecord,
  opensRecheckWindow,
  restoreCheck,
} from "./checkRecord";
import { enqueueItemSave, waitForItemSaves } from "./itemSaveQueue";
import { saveOfflineList } from "./offlineLists";
import {
  CHECK_SAVE_TIMEOUT_MS,
  dropUnsentChecks,
  flushUnsentChecks,
  forgetPressedChecks,
  hasUnsentChecks,
  holdUnsentCheck,
  isConnectionFailure,
  reconcileUnsentChecks,
  rememberPressedChecks,
  unsentCheckOf,
  withUnsentChecks,
  type UnsentCheck,
} from "./unsentChecks";
import { useUnsentChecks } from "./useUnsentChecks";
import {
  isFailedCheck,
  rememberFailedCheck,
  rememberSavedCheck,
  savedCheckedAt,
} from "./savedChecks";
import { groupDeleteMessage, useSwipeOpenRow } from "./SwipeDeleteRow";
import { lastChecked } from "./lastChecked";
import { hiddenToReturn, purchaseSuggestions } from "./purchaseSuggestions";
import { isRecurringList, reuseWords } from "./recurring";
import { RESTOCK_INITIAL } from "./restock";
import { RestockBarRow } from "./RestockBarRow";
import {
  NO_RESTOCK_BAR_MEMORY,
  restockBarCandidates,
  restockBarScript,
  restockBarSkipTargets,
} from "./restockBar";
import {
  moveItemTo,
  reorderVisibleItems,
  withNeighborPlace,
} from "./itemOrder";
import { useDelayedHide } from "./useDelayedHide";
import { applyItemDragPreview, type ItemDragPreview } from "./itemDragPreview";
import {
  blockId,
  detectSortTarget,
  isSectionId,
  placeOfSection,
  itemSortAnnouncements,
  restrictToScrollArea,
  restrictToVerticalAxis,
  screenReaderInstructions,
  sectionId,
  sectionOfTarget,
  ungroupedSectionId,
  useItemSortSensors,
} from "./itemSorting";
import { ListBadges } from "./ListBadges";
import { ListMenu } from "./ListMenu";
import { MemberLegend } from "./MemberLegend";
import { OrganizeItemsLink } from "./OrganizeItemsLink";
import { SelectionList } from "./SelectionList";
import { SHOW_CHECKED_PARAM } from "./showChecked";
import {
  SAVED_ITEMS_BUTTON_CLASS,
  SavedItemsButtonLabel,
} from "./savedItemsButton";
import { ShowCheckedToggle } from "./ShowCheckedToggle";
import { TransferItemsDialog, type TransferMode } from "./TransferItemsDialog";
import {
  discardItemEdit,
  retryItemEdit,
  saveItemEdit,
  setDeleteError,
  useUnsavedChanges,
  withUnsavedEdit,
  type ItemEditBody,
} from "./unsavedEdits";
import { useCollapsedGroups } from "./useCollapsedGroups";
import { useRemoteListSync } from "./useRemoteListSync";
import { useRestockBar } from "./useRestockBar";
import { useTokyoDay } from "./useTokyoDay";
import { usePublishList } from "./usePublishList";
import { ModeratedNotice } from "./PublishConfirmDialog";

// 02_画面配置 共通4：結果の通知は数秒で消す
const NOTICE_DURATION_MS = 5000;

// D-277：候補を押したときに、ほかの画面でその項目が削除されていたとき（API-34 の item_ids の422）。一括削除の文にそろえる
const RETURN_PURCHASE_GONE_MESSAGE =
  "追加する項目の情報が正しくありません。リストを読み直してください。";

// D-294：「すべて再表示」より先に、ほかのメンバーが全部の項目を消した・移した、またはグループごと隠していたとき
const UNHIDE_REFUSED_MESSAGE =
  "ほかのメンバーが変更したため、再表示できませんでした。";

// 自分のリストの間で使うのはコピー・移動だけ。取り込み（import）は公開画面（F-33）
type OwnTransferMode = Exclude<TransferMode, "import">;

// SC-07-7：チェックで最後の行が隠れたときに、カーソルを移す先（隠れた持ち物を出し直せるスイッチ）
const SHOW_CHECKED_SWITCH_ID = "show-checked-switch";

// 動かした持ち物を、相手の持ち物の前に入れるか（指の位置が相手の真ん中より上なら前）
function dropsBefore(
  active: Active,
  over: Over,
  activatorEvent: Event,
): boolean {
  const dragged = active.rect.current.translated;
  if (!dragged) return true;
  const initial = active.rect.current.initial;
  const pressedAt = getEventCoordinates(activatorEvent);
  // 行の上端・下端をつかんだ場合も、指の位置で前後を選ぶ。キーボードは行の中央を使う。
  const y =
    initial && pressedAt
      ? dragged.top + pressedAt.y - initial.top
      : dragged.top + dragged.height / 2;
  return y < over.rect.top + over.rect.height / 2;
}

// API-07 と同じ並び（全体の sort_order、同じならid の小さい順）
function byListOrder(a: PackingListItem, b: PackingListItem): number {
  return a.sort_order - b.sort_order || a.id - b.id;
}

// D-245（利用者が案から選んだ）：1件ずつ押したチェック。外してから1分以内の付け直しは、前回のチェックとチェックした人を
// 変えずに出す（保存しても変わらない。「今日」を一度出してから戻さない）。外した時刻は recentUnchecks に覚える
function toggledLocally(
  item: PackingListItem,
  recentUnchecks: Map<number, number>,
): PackingListItem {
  const checked = !item.is_checked;
  const now = Date.now();
  const keepRecord =
    checked && keepsCheckRecord(recentUnchecks.get(item.id), now);
  if (!checked && opensRecheckWindow(item.last_checked_at, now)) {
    recentUnchecks.set(item.id, now);
  } else {
    recentUnchecks.delete(item.id);
  }
  return keepRecord
    ? { ...item, is_checked: true }
    : checkedLocally(item, checked);
}

// D-130・D-223：チェックした人・追加・変えた人は、API-07 と、チェック・名前・メモを変える応答や項目を足す応答だけが返す。
// D-278：普段の購入間隔は、API-07 とチェックを変える応答（API-11・37）だけが返す。
// 返さない応答（API-25 など）はどれも変えないので、持ち物を置き換えるときに前の値を残す
function keepOmittedFields(
  saved: PackingListItem,
  before: PackingListItem | undefined,
): PackingListItem {
  return {
    ...saved,
    checked_by:
      saved.checked_by !== undefined
        ? saved.checked_by
        : (before?.checked_by ?? null),
    edited_by:
      saved.edited_by !== undefined
        ? saved.edited_by
        : (before?.edited_by ?? null),
    purchase_interval_days:
      saved.purchase_interval_days !== undefined
        ? saved.purchase_interval_days
        : (before?.purchase_interval_days ?? null),
  };
}

// 今もある番号だけを残す。1つも減らないときは同じものを返し、描画し直さない
function keepExisting(
  selected: ReadonlySet<number>,
  existing: ReadonlySet<number>,
): ReadonlySet<number> {
  const kept = [...selected].filter((id) => existing.has(id));
  return kept.length === selected.size ? selected : new Set(kept);
}

const DRAG_MODIFIERS = [restrictToVerticalAxis];
const SPLIT_DRAG_MODIFIERS = [restrictToVerticalAxis, restrictToScrollArea];
// D-125：分割表示の上下の一方に出すときの、中身のスクロールする入れ物。左右の余白まで広げ、余白の分だけ中を戻す。
// 上下に分けると見える量が減るので、間の余白を詰める（利用者の指示）。行・見出しの大きさは、選んだ文字の大きさのまま（D-135）
const COMBINED_SPLIT_SCROLL =
  "split:-mx-5 split:flex split:min-h-0 split:flex-1 split:flex-col split:gap-2 split:overflow-x-hidden split:overflow-y-auto split:overscroll-contain split:px-5 split:pt-2 split:pb-4";

// D-124：まとめ表示（SC-20）の中の1つのリストとして出すときの枠。リストそのものの操作（「…」）・説明文は出さず、
// 見出し（リスト名・共同編集の印・たたむ矢印）の下に、SC-07 と同じ中身を出す
export type CombinedFrame = {
  viewId: number;
  // リストごとたたんでいるか（この端末のブラウザに覚える）
  collapsed: boolean;
  onToggleCollapsed: () => void;
  // 画面下の通知・エラーを出す場所。リストが複数並ぶので、画面に1つだけ置き、そこへ出す
  footer: HTMLElement | null;
  // D-125：分割表示で上下の一方に出しているとき。持ち上げた行を、そのリストのスクロールする範囲の中に留める。
  // 上下の形（見出しの固定・中身のスクロール）は CSS（split:）で決めるので、開いたときから分割表示で描ける
  split: boolean;
  // D-233：分割表示では「よく使う項目から追加」を画面の下の帯に1つだけ置き、押してから追加するリストを選ぶ。
  // 帯からこのリストのパネル（SC-08）を開けるよう、リスト名と開く関数を渡す。画面から外れるときは null
  registerSavedPanel: (listId: number, entry: SavedPanelEntry | null) => void;
};

// D-233：分割表示の下の帯のメニューに出すリスト名と、そのリストの「よく使う項目から追加」を開く関数
export type SavedPanelEntry = { title: string; open: () => void };

type Props = {
  list: PackingListDetail;
  // D-148：ページ（Server Component）が描くたびに作る印。手元に残した画面を使い回したかを見分ける（lib/pageReuse.ts）
  renderId: string;
  // D-279：ページ（Server Component）がこの画面を描いた日（日本時間）。上の行（SC-07-30）と項目の行の「n日前」を、
  // サーバーが描いたとおりに引き継ぐために使う。0時をまたいで開いたとき・端末の時計がずれているときに、候補・日数が
  // 食い違わないようにするため（引き継いだ後に、端末の今日へ切り替える。useTokyoDay）
  renderedDay?: string;
  // SC-07-17：お気に入りに保存するときのカテゴリーの選択肢（API-18）
  categories: Category[];
  // D-94：チェック済みを表示したまま SC-06・SC-09 へ行って戻ったときだけ true
  initialShowChecked: boolean;
  // 共通2の「←」の行き先。SC-07-4・D-73：同じ行の右端に「…」を置く（SC-07 だけ）。
  // 「←」の部品そのものは受け取らず、ここで作る。ページ（Server Component）で作った部品を渡すと、項目の多いリストでは
  // React が後から別に届け、開発時のコンソールに key の警告（「←」は並びではないので、本当は要らない）が出るため
  backHref?: string;
  // F-35・D-119：共同編集の配信の接続先。設定がなければ null（開き直すと最新になる）
  realtime: RealtimeConfig | null;
  // D-124：SC-07 をまとめ表示から開いたときの、そのまとめ表示のID。SC-06・SC-09 へ進むときにも渡す
  combinedViewId?: number | null;
  // D-124：まとめ表示（SC-20）の中に出すとき
  combined?: CombinedFrame;
  // D-304：通信できなくて、端末に覚えた内容で出しているとき（features/offline/OfflineScreen）。
  // 通信が戻るまで API-07 を読み直し続け、読めたら onFresh にリストのIDを渡す
  offline?: OfflineReading;
};

// D-279：「いつもの」・上の行に渡す項目を作らない間の、空の並び（同じ入れ物を使い、選び直しを起こさない）
const NO_USUAL_ITEMS: PackingListItem[] = [];

// SC-07 自分のリストの内容（通常画面）。持ち物の追加・削除で件数や公開の表示が変わるので、
// 画面の状態として持ち、保存できた値（D-71）で表示を更新する。
// まとめ表示（SC-20、D-124）でも同じ部品を使い、リストごとに1つずつ並べる（同じ処理を二重に持たない）
export function ListDetail({
  list,
  renderId,
  renderedDay,
  categories,
  initialShowChecked,
  backHref,
  realtime,
  combinedViewId = null,
  combined,
  offline,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  // サーバーとブラウザで同じ値になるIDを渡し、読み上げ用の要素のIDをそろえる
  const dndId = useId();
  // D-124：まとめ表示では同じ画面に複数のリストが並ぶので、カーソルの移り先のスイッチもリストごとに分ける
  const showCheckedSwitchId = `${SHOW_CHECKED_SWITCH_ID}-${list.id}`;
  const combinedHeadingId = useId();
  // D-154：SC-07 のリスト名。上に残した「←」の行の下に隠れたら、行の中にリスト名を出す
  const pageHeadingId = useId();
  const combinedContentId = useId();
  const sensors = useItemSortSensors();
  // D-148：手元に残した画面を使い回して開き直したときは、そのときの古い読み込み結果ではなく、最後に見ていた状態から始める
  // （足した持ち物・付けたチェックが、裏で読み直すまで一瞬消えて見えないように）。読み直した内容は、届いたら取り込む
  const snapshotAt = snapshotKey(list.id, combined?.viewId);
  // D-304：端末に覚えた内容で出したときも、使い回した画面と同じく、出した直後から裏で読み直す
  const reused = useReusedRender(renderId) || offline !== undefined;
  // D-302：まだ送っていないチェックは、画面を離れて戻っても（まとめ表示との行き来も）付けたまま出す。
  // D-303：ページを読み込んだ直後だけは、サーバーが描いたとおりに出し、描いた後に端末から戻して重ねる（下の onRestored）
  const hydrating = useHydrating();
  const [initial] = useState(() => {
    const contents = (reused && lastSeenList(snapshotAt)) || list;
    return hydrating ? contents : withUnsentChecks(list.id, contents);
  });
  // D-250：状態は隠した項目・グループも含む全部を持つ（allItems・allGroups）。並べ替えの保存（API-19・36）と
  // 開き直し用の控えだけが全部を使い、一覧・件数・操作は隠したものを除いた items・groups を使う
  const [storedItems, setItems] = useState(initial.items);
  // D-98：グループの順番は見出しを動かして変えるので、画面の状態として持つ
  const [allGroups, setGroups] = useState(initial.groups);
  // D-295：未分類の項目は、いつも画面の上から下への順に並べて使う（Laravel と同じ）
  const allItems = useMemo(
    () => arrangeUngrouped(allGroups, storedItems),
    [allGroups, storedItems],
  );
  // D-293：追加の取り消しで、グループごと隠し直している途中のグループ
  const [closingGroupIds, setClosingGroupIds] = useState<readonly number[]>([]);
  // D-250（利用者が案から選んだ）：隠した項目・グループは、この画面の一覧・件数・操作にないものとして扱い、
  // 下の帯の「隠した項目・グループ」にだけ出す。隠したグループの項目も一緒に隠れる
  const { groups, items } = useMemo(
    () => shownContents(allGroups, allItems, closingGroupIds),
    [allGroups, allItems, closingGroupIds],
  );
  // D-285・D-293（利用者の指示）：「いつもの」（D-286）・追加欄の候補には、隠した項目と、隠したグループの中の項目も出す
  // （選ぶと、再表示して今日のリストへ戻す）
  const reusable = useMemo(
    () => reusableItems(allGroups, allItems),
    [allGroups, allItems],
  );
  // D-250・D-252：下の帯の「隠した項目・グループ」の一覧を開いているか。画面の中だけで持ち、開き直したら閉じて始める（D-238 と同じ）
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const hiddenToggleId = useId();
  const savedItemsButtonId = useId();
  const [draggingItemId, setDraggingItemId] = useState<number | null>(null);
  // グループの見出しを動かしている間は DragOverlay を置かない（SC-09 と同じ）。置いたままだと、
  // 離したときの動きの間だけ元のグループが透明になり、一度消えてから移動先に出る（利用者の指示）
  const [draggingGroup, setDraggingGroup] = useState(false);
  const [itemPreview, setItemPreview] = useState<ItemDragPreview | null>(null);
  const itemPreviewRef = useRef<ItemDragPreview | null>(null);
  // F-35：リスト名・説明・カテゴリー・「くり返し使うリスト」の設定（D-286）は、共同編集の所有者が変えると
  // メンバーの画面でも変わるので、状態として持つ
  const [meta, setMeta] = useState({
    title: initial.title,
    description: initial.description,
    category: initial.category,
    is_recurring: initial.is_recurring,
    is_recurring_chosen: initial.is_recurring_chosen,
  });
  // D-286：くり返し使うリストだけ、チェックの履歴から「いつもの」（SC-08）・追加欄の候補を出す。
  // D-287：その言葉は、買い物のリストとほかのリストで変える
  const recurring = isRecurringList(meta);
  const reuseText = reuseWords(meta.category.name);
  // D-230：公開リスト詳細（SC-11）でこのリストの公開リストを削除して戻ったときは、結果を画面下に出し、
  // 読み直し（API-07）を待たずに公開中の印・「公開ページを見る」を外す
  const [carried] = useState(peekCarriedNotice);
  const removedPublication =
    carried?.removedPublicId !== undefined &&
    carried.removedPublicId === initial.public_list_id;
  const [isPublic, setIsPublic] = useState(
    initial.is_public && !removedPublication,
  );
  const [publicListId, setPublicListId] = useState(
    removedPublication ? null : initial.public_list_id,
  );
  // D-136：公開内容を保存した日時（「11/29の内容」）。公開していなければ null
  const [publicUpdatedAt, setPublicUpdatedAt] = useState(
    removedPublication ? null : initial.public_updated_at,
  );
  const [moderated, setModerated] = useState(Boolean(initial.moderated_at));
  // D-114：限定公開のリンク。作る・止めるの結果をこの画面の中で持ち、開き直したときは API-07 の値から始める
  const [shareToken, setShareToken] = useState(initial.share_token);
  const hasShareLink = list.is_owner && !moderated && shareToken !== null;
  // D-119：共同編集のメンバーの数（所有者を除く）と招待リンク。招待・外す操作の結果をこの画面の中で持つ
  const [memberCount, setMemberCount] = useState(initial.member_count);
  // D-268：リスト名の下に出すメンバー（所有者とメンバー全員の表示名と色）。API-07 を読み直すたびに入れ替える
  const [members, setMembers] = useState(initial.members ?? []);
  // D-309：写真の読み取りを使えるか。端末に覚えた内容（D-304）には入っていないので、読み直したときに入れる
  const [canReadPhoto, setCanReadPhoto] = useState(initial.can_use_ai === true);
  const [isFakeAi, setIsFakeAi] = useState(initial.is_fake_ai === true);
  const [invite, setInvite] = useState<InviteLink | null>(
    initial.invite_token && initial.invite_expires_at
      ? {
          invite_token: initial.invite_token,
          invite_expires_at: initial.invite_expires_at,
        }
      : null,
  );
  const listStatus = {
    isPublic,
    hasShareLink,
    isCollaborating: !list.is_owner || memberCount > 0,
    isInviting: invite !== null,
  };
  const moderatedNoticeId = useId();
  // 画面下の結果の通知。コピー・移動の後は移し先を「開く」リンクを添える（D-118）。
  // D-255：項目1件を削除した後は「元に戻す」を添え、消した項目（restore）を持つ。
  // D-271：「いつもの」から戻した後も「元に戻す」を添え、戻した項目と戻す前の状態（recheck。Laravel が返した、D-285）を持つ。
  // D-230：公開リスト詳細（SC-11）で公開リストを削除して戻ったときは、その結果から始める。
  // D-256：公開リスト・限定公開のリストをコピーして移ってきたときも同じ
  const [notice, setNotice] = useState<
    | string
    | { text: string; href: string }
    | { text: string; restore: PackingListItem }
    // D-307：新しく足した項目もあるときは、ボタンを「リストにあった3件を元に戻す」にする（undoLabel）
    | { text: string; recheck: ReusedItem[]; undoLabel?: string }
    | null
  >(carried?.text ?? null);
  const [reordering, setReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  // D-255：「元に戻す」に失敗したときの理由。行はもうないので、画面下の通知の所に出す（C-05）
  const [restoreError, setRestoreError] = useState<string | null>(null);
  // D-99：見出しのチェックで送信中のグループ（未分類は null、送信中でなければ undefined）
  const [groupChecking, setGroupChecking] = useState<number | null | undefined>(
    undefined,
  );
  const [groupCheckError, setGroupCheckError] = useState<string | null>(null);
  // D-106：復元や移動の後に、遅れて届いた空グループの応答を反映しない。
  const emptyGroupCheckVersions = useRef(new Map<number, number>());
  // 猶予中の取り消しでは、その操作で新しくチェックした持ち物だけを戻す（利用者の指示）。
  const groupCheckUndo = useRef(new Map<number | null, ReadonlySet<number>>());
  // SC-07-18・D-100：「選んで削除」の選ぶ表示。選んだ持ち物とグループは、この画面の中だけに持つ
  const [selecting, setSelecting] = useState(false);
  // SC-07-21・D-118：同じ選ぶ表示を「別のリストへコピー・移動」でも使う。画面下のボタンだけが変わる
  const [selectPurpose, setSelectPurpose] = useState<"delete" | "transfer">(
    "delete",
  );
  // 移し先を選んでいるコピー・移動。開いたときに選んでいた持ち物を保つ
  const [transfer, setTransfer] = useState<{
    mode: OwnTransferMode;
    itemIds: number[];
  } | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [selectedGroupIds, setSelectedGroupIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  // D-265：選ぶ表示の「チェック済みを選択」で、隠していたチェック済みを出したか。選ぶ表示を終えたら隠した状態に戻す
  const [checkedShownForSelect, setCheckedShownForSelect] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  // D-94：チェック済みは初めは隠す。画面の中だけの状態で、開き直すと隠した状態から始まる。
  // 表示したまま SC-06・SC-09 へ行って戻ったときだけ、表示を引き継ぐ（利用者の指示）
  const [showChecked, setShowChecked] = useState(initialShowChecked);
  // D-110：たたんだグループ。この端末のブラウザにリストごとに覚えるので、開き直しても保つ
  // 隠したグループの分も持つ（候補から再表示したときに開く、D-293）
  const collapsedGroups = useCollapsedGroups(
    list.id,
    allGroups.map((group) => group.id),
  );
  // SC-07-17：お気に入りに保存しようとしている持ち物。null なら保存のダイアログを出さない
  const [savingItem, setSavingItem] = useState<PackingListItem | null>(null);
  // SC-07-27・D-172：「グループを保存」で保存しようとしているグループ。null なら保存のダイアログを出さない
  const [savingGroupId, setSavingGroupId] = useState<number | null>(null);
  // D-189（利用者の指示）：上の2つは行・見出しの「…」から開く。「キャンセル」（Esc・外枠も同じ）で閉じたら、
  // 開いた行の「…」を開き直す。保存できたときは開き直さない（次に開くときに置き換わる）
  const backToRowMenu = useRef<(() => void) | null>(null);
  function openFromRowMenu(open: () => void, backToMenu: () => void) {
    backToRowMenu.current = backToMenu;
    open();
  }
  function cancelRowMenuDialog(close: () => void) {
    const back = backToRowMenu.current;
    backToRowMenu.current = null;
    close();
    back?.();
  }
  // SC-07-28・D-249：チェックの履歴を見ている項目。null ならダイアログを出さない。行の「…」から開いたときは、
  // 閉じたら（「閉じる」・Esc・外枠）その行の「…」を開き直す（D-189）。「3日前」から開いたときは開き直さない
  const [historyItem, setHistoryItem] = useState<PackingListItem | null>(null);
  // SC-07-5・SC-08：よく使う項目の選択パネル。この画面の中で開くので、
  // チェック済みの表示（SC-07-20）は、開け閉めしても消えない（D-94）
  const [panelOpen, setPanelOpen] = useState(false);
  // D-279：上の行（SC-07-30）から開いたときに、買い足し候補をはじめから全部出すか（SavedItemPanel の showAllRestock）
  const [panelShowsAllRestock, setPanelShowsAllRestock] = useState(false);
  // D-161：追加欄に貼り付けた2行以上の文。「まとめて追加」のダイアログを開いている間だけ持つ。
  // D-247：groupId は貼り付けた追加欄のグループ（null は一覧の下の追加欄）
  const [pasted, setPasted] = useState<{
    text: string;
    groupId: number | null;
  } | null>(null);
  // D-134：画面の下の空きを押したときに、一覧の下の追加欄を開く
  const addItemRow = useRef<AddItemRowHandle>(null);
  const inlineEditor = useRef<AddItemRowHandle>(null);
  const [inlineAddition, setInlineAddition] = useState<
    (InlineAddition & { shownAfter?: number }) | null
  >(null);
  const pendingAdds = useUnsavedItems(list.id, {
    onSaved: handleAdded,
    onFailed: (failure) => {
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) router.refresh();
    },
  });
  // D-134：スマホで入力している間（キーボードが出ている間）は、画面の下の帯を隠す（SC-07 だけ）。
  // 固定した帯がキーボードの上に浮いて、入力欄や持ち物に重なるのを防ぐ
  const typingOnTouch = useTypingOnTouch(!combined);
  // D-233：まとめ表示の分割表示の下の帯から、このリストの「よく使う項目から追加」（SC-08）を開けるようにする。
  // 帯のメニューにはリスト名を出すので、名前が変わったら渡し直す
  const registerSavedPanel = combined?.registerSavedPanel;
  useEffect(() => {
    if (!registerSavedPanel) return;
    registerSavedPanel(list.id, {
      title: meta.title,
      open: () => {
        setPanelShowsAllRestock(false);
        setPanelOpen(true);
      },
    });
    return () => registerSavedPanel(list.id, null);
  }, [registerSavedPanel, list.id, meta.title]);
  // D-105：左スワイプで「削除」を出している行（持ち物は item-ID、グループは group-ID）。開けるのは1行だけ
  const {
    setSwipeOpenKey,
    swipeProps,
    swipeOpen: swipeRowOpen,
  } = useSwipeOpenRow();
  // D-105・D-275：見出しの左スワイプ・「…」の「削除」で消そうとしているグループ。確認してから中の持ち物ごと消す
  // D-257：下の帯の「隠した項目・グループ」の一覧から消すとき（hidden）は、中の隠した項目も一緒に消す。
  // reopenMenu は、見出し・その一覧の行の「…」から選んだときに、確認の「キャンセル」で「…」を開き直すもの（D-189）
  const [swipeDeleteGroup, setSwipeDeleteGroup] = useState<{
    id: number;
    name: string;
    hidden?: boolean;
    reopenMenu?: () => void;
  } | null>(null);
  // 行が隠れた後にカーソルを移す先。表示が変わってから移すので、描画に使わない ref に置く
  const pendingFocusId = useRef<string | null>(null);
  // 最後の操作が指・マウスか。カーソルを移すときに画面をスクロールさせるかを決める（D-94）
  const pointerInput = useRef(false);
  // D-277：追加欄の候補から戻している途中の項目
  const [returningIds, setReturningIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  const publishBlocked =
    reordering || groupChecking !== undefined || bulkDeleting || selecting;
  const publication = usePublishList({
    listId: list.id,
    categoryId: meta.category.id,
    blocked: publishBlocked,
    onPublished: (result, action) => {
      rememberPublishedList(list.id, result.id);
      setIsPublic(true);
      setPublicListId(result.id);
      setPublicUpdatedAt(result.content_updated_at ?? result.published_at);
      setNotice(
        action === "refresh" ? "公開内容を更新しました。" : "公開しました。",
      );
    },
    onModerated: () => {
      rememberPublishedList(list.id, null);
      rememberShareLink(list.id, false);
      setModerated(true);
      setIsPublic(false);
      setPublicListId(null);
      setPublicUpdatedAt(null);
    },
  });
  // F-35・D-119：共同編集のリストでは、ほかのメンバーの変更が届くたびに API-07 を読み直して反映する。
  // 所有者だけで招待リンクを出している間も聞き、最初の人が参加したらすぐ人数を変える。
  const syncNow = useRemoteListSync<PackingListDetail>({
    listId: list.id,
    path: `/lists/${list.id}`,
    realtime,
    enabled: !list.is_owner || memberCount > 0 || invite !== null,
    // ドラッグ中・並べ替えやまとめて操作の保存中は、表示の途中の状態を壊さないよう、終わるまで待つ
    busy:
      draggingItemId !== null ||
      draggingGroup ||
      reordering ||
      groupChecking !== undefined ||
      bulkDeleting ||
      publication.sending,
    onSynced: (latest) => {
      applyRemoteList(latest);
      offline?.onFresh(list.id);
    },
    timeoutMs: offline && OFFLINE_READ_TIMEOUT_MS,
  });
  // D-148：手元に残した画面を使い回して出したときは、出した直後に裏で API-07 を読み直して取り込む。
  // router.refresh は手元に残したほかの画面（一覧・ほかのリスト）も捨てるので使わない。
  // 自分の操作の送信中は、終わってから読む（useRemoteListSync）。画面を開いた操作なので、ログインの期限を延ばす（D-36）
  useEffect(() => {
    if (reused) syncNow({ userActivity: true });
  }, [reused, syncNow]);
  // D-150：まだ保存できていない名前・メモの編集と、削除に失敗した理由（画面を離れて戻っても残る）
  const unsavedChanges = useUnsavedChanges(list.id, {
    onEdited: handleEdited,
    onFailed: handleEditFailed,
  });
  // D-302：通信できなくて、まだ送っていないチェックの数（画面を離れて戻っても残る）。通信が戻ったら送り、結果をここで受け取る
  const unsentCheckCount = useUnsentChecks(list.id, {
    onSent: (_check, saved) => handleUnsentSent(saved),
    onRefused: handleUnsentRefused,
    onRestored: handleUnsentRestored,
  });
  const { delayedIds, hideLater, cancelHide, isWaitingToHide } =
    useDelayedHide(handleHideDelayEnd);
  const {
    delayedIds: delayedGroupIds,
    hideLater: hideGroupLater,
    cancelHide: cancelGroupHide,
    isWaitingToHide: isGroupWaitingToHide,
  } = useDelayedHide(handleEmptyGroupHideEnd);
  // D-254（利用者の指示）：チェック済みを表示している間にチェックを付けた項目は、付いたことが分かるよう、
  // 隠すときと同じ1秒だけ元の位置に残してから下へ動かす。その間に外したら動かさない
  const {
    delayedIds: settlingIds,
    hideLater: sinkLater,
    cancelHide: cancelSink,
  } = useDelayedHide(handleSinkDelayEnd);
  const isCheckedHidden = (item: PackingListItem) =>
    item.is_checked && !showChecked;
  // D-254：チェック済みを表示している間、グループ（未分類も）の下（チェック済みの側）に並べる項目か。
  // 付けた直後の1秒と、隠れるのを待っている間（delayedIds）は元の位置に残す
  const sinksBelow = (item: PackingListItem) =>
    showChecked &&
    item.is_checked &&
    !settlingIds.has(item.id) &&
    !delayedIds.has(item.id);
  const today = useTokyoDay(renderedDay);
  // D-279（利用者の指示）：くり返し使うリスト（D-286）の SC-07 では、リスト名の下に買い足し候補を1行で出す（SC-07-30）。
  // まとめ表示（SC-20）には出さない。見送りと表示の設定は、見ている本人のIDごとにこの端末へ覚える（通信しない）。
  // API がまだ本人のIDを返していない間は、行も設定も出さない
  const restockBarOwner = recurring && !combined ? list.viewer_id : undefined;
  const restockBar = useRestockBar(restockBarOwner, list.id);
  // 覚えた値を読む前（サーバーでの表示・ページを読み込んだ直後）は、設定はオン・見送りなしとして描く（RestockBarRow の script が先に直す）
  const restockBarOn =
    restockBarOwner !== undefined && restockBar.memory?.off !== true;
  // D-270・D-278：「いつもの」と上の行に渡す項目。保存中・失敗した名前の編集は、行と同じく書いた内容で出す。
  // D-285・D-293：隠した項目も、隠したグループの中の項目も入れる。使わない間は作らない
  const usualItems = useMemo(
    () =>
      recurring && (panelOpen || restockBarOn)
        ? reusable.map((item) =>
            withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
          )
        : NO_USUAL_ITEMS,
    [recurring, panelOpen, restockBarOn, reusable, unsavedChanges.edits],
  );
  // D-307：写真から足すときに、同じ項目の印を付けるための今の中身。「いつもの」と同じ項目を、画面の上から下への順で渡す
  const photoTarget = useMemo<TargetList>(
    () => ({
      id: list.id,
      title: meta.title,
      recurring,
      groups: allGroups,
      items: panelOpen
        ? listSections(allGroups, reusable)
            .flatMap((section) => section.items)
            .map((item) =>
              withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
            )
        : NO_USUAL_ITEMS,
    }),
    [
      list.id,
      meta.title,
      recurring,
      allGroups,
      panelOpen,
      reusable,
      unsavedChanges.edits,
    ],
  );
  // D-279：端末の記録を読む前（サーバーが描くとき・それを引き継ぐとき）は、サーバーが描いた日で候補を選ぶ。
  // 読んだ後は端末の今日に切り替える（「選んで追加」はその後にしか開けないので、「いつもの」とは食い違わない）
  const restockDay =
    restockBar.memory === null && renderedDay !== undefined
      ? renderedDay
      : today;
  // D-279：上の行の候補は、「いつもの」の買い足し候補（D-278）と同じものを1回だけ選び、両方で使う。
  // 項目・日付が変わったときだけ選び直す（入力中・ドラッグ中は選び直さない）
  const restock = useMemo(
    () => (restockBarOn ? restockOf(allGroups, usualItems, restockDay) : null),
    [restockBarOn, allGroups, usualItems, restockDay],
  );
  const skippedRestock =
    restockBar.memory?.skipped ?? NO_RESTOCK_BAR_MEMORY.skipped;
  const restockBarItems = useMemo(
    () =>
      restock === null
        ? NO_USUAL_ITEMS
        : restockBarCandidates(restock, skippedRestock),
    [restock, skippedRestock],
  );

  // SC-07-5・SC-08：「選んで追加」を開く。D-279：上の行から開いたときだけ、買い足し候補をはじめから全部出すことがある
  function openPanel(showAllRestock = false) {
    setPanelShowsAllRestock(showAllRestock);
    setPanelOpen(true);
  }

  // D-279（利用者の指示）：上の行を押したら、「選んで追加」を「いつもの」で開く（今までの入口と同じ画面。何も選ばず、追加もしない）。
  // 「いつもの」の買い足し候補は、はじめは5件だけ出す（D-278）。行に出している候補が、見送った・隠した候補の後ろに回って
  // その5件に入らないときだけ、「もっと見る」を押した状態で開く（行に出した候補を、開いてすぐ確かめられるように）
  function handleRestockOpen() {
    openPanel(
      restock !== null &&
        restockBarItems.some(
          (item) => restock.indexOf(item) >= RESTOCK_INITIAL,
        ),
    );
  }

  // D-279（利用者の指示）：上の行の「×」。今出している候補（「ほかn件」の分も。同じ商品のほかの項目も）を見送り、この端末に覚える。
  // 確認も知らせも出さず、通信もしない（項目・チェック・履歴・リストの更新日時・ほかのメンバーの画面は変わらない）。
  // 「いつもの」の買い足し候補からは消さない。キーボードで押したときは、押した行が消えるので「選んで追加」へカーソルを移す（D-189）
  function handleRestockSkip() {
    if (!pointerInput.current) {
      document.getElementById(savedItemsButtonId)?.focus();
    }
    restockBar.skip(
      restockBarSkipTargets(restockBarItems, usualItems),
      allItems.map((item) => item.id),
    );
  }

  // D-254（利用者の指示）：チェック済みを表示している間は、どのグループ（未分類も）も未チェックを上、
  // チェック済みを下に並べる。保存した順番（sort_order）は変えず、表示だけを並べ替える。
  // 上・下それぞれの中は元の順のまま（お店の売り場の順に並べている人の並びを崩さないため）
  function arrangeChecked(sectionItems: PackingListItem[]): PackingListItem[] {
    if (!showChecked) return sectionItems;
    return [
      ...sectionItems.filter((item) => !sinksBelow(item)),
      ...sectionItems.filter(sinksBelow),
    ];
  }

  // D-254：チェック済みを表示している間に別のグループへ置くとき、未チェックの項目をチェック済みの間に置いたら
  // 未チェックの最後へ、チェック済みの項目を未チェックの間に置いたらチェック済みの先頭へ並べる。
  // 置いた位置の目印（anchor）を、項目と同じ側の端の項目に置き換える
  function anchorOnSameSide(
    all: PackingListItem[],
    moving: PackingListItem,
    section: string,
    anchor: { id: number; before: boolean } | null,
  ): { id: number; before: boolean } | null {
    if (!anchor || !showChecked) return anchor;
    const target = all.find((item) => item.id === anchor.id);
    const sinks = sinksBelow(moving);
    if (!target || sinksBelow(target) === sinks) return anchor;
    const sameSide = all.filter(
      (item) =>
        sectionOf(item) === section &&
        item.id !== moving.id &&
        sinksBelow(item) === sinks,
    );
    // 同じ側にほかの項目がなければ、どこに置いても並びは同じなので、そのまま
    if (sameSide.length === 0) return anchor;
    return sinks
      ? { id: sameSide[0].id, before: true }
      : { id: sameSide[sameSide.length - 1].id, before: false };
  }

  // D-95：画面は隠れたチェック済みも含む全件（items）を持ち、表示だけを絞る。
  // 隠している間にチェックを付けた持ち物は、少しの間だけ表示に残す（delayedIds）。
  const isVisibleItem = (item: PackingListItem) =>
    !isCheckedHidden(item) || delayedIds.has(item.id);
  const visibleItems = items.filter(isVisibleItem);
  const previewItems = applyItemDragPreview(items, itemPreview);
  // D-122：チェック済みの持ち物を、隠しているグループへ動かしている間も、その行は出したままにする
  const sortableItems = previewItems.filter(
    (item) => isVisibleItem(item) || item.id === draggingItemId,
  );
  const draggingItem = items.find((item) => item.id === draggingItemId);
  // 「グループを保存」の対象。ほかのメンバーがグループを消したら、ダイアログも出さない
  const savingGroup = groups.find((group) => group.id === savingGroupId);
  const checkedItems = items.filter((item) => item.is_checked);
  const sectionsWithItems = new Set(items.map((item) => item.group_id));
  const checkedEmptyGroups = groups.filter(
    (group) => group.is_checked && !sectionsWithItems.has(group.id),
  );
  const hasCheckedToShow =
    checkedItems.length > 0 || checkedEmptyGroups.length > 0;
  if (
    showChecked &&
    checkedItems.length === 0 &&
    checkedEmptyGroups.length === 0
  )
    setShowChecked(false);

  // 項目がフィルターで全部隠れる見出しだけを出さない。空のグループは既存のチェック判定で扱う。
  const visibleSections = new Set(visibleItems.map((item) => item.group_id));
  const hiddenSectionIds = new Set<number | null>();
  for (const section of sectionsWithItems) {
    if (!visibleSections.has(section)) hiddenSectionIds.add(section);
  }
  if (!showChecked) {
    for (const group of checkedEmptyGroups) {
      if (!delayedGroupIds.has(group.id)) hiddenSectionIds.add(group.id);
    }
  }
  const visibleGroups = groups.filter(
    (group) => !hiddenSectionIds.has(group.id),
  );
  // D-295：未分類の項目を出す場所。すぐ下のグループが見えていなければ、次に見えるグループの上（なければいちばん下）
  const anchors = shownAnchors(allGroups, visibleGroups);
  // 項目を出す区切り（グループか、未分類の場所）のID
  function sectionOf(item: PackingListItem): string {
    return item.group_id !== null
      ? sectionId(item.group_id)
      : ungroupedSectionId(
          item.above_group_id === null
            ? null
            : (anchors.get(item.above_group_id) ?? null),
        );
  }

  // D-94：引き継ぎの印はURLから取り除き、再読み込みでは隠した状態から始める（D-232：グループごとの印も）
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SHOW_CHECKED_PARAM)) return;
    url.searchParams.delete(SHOW_CHECKED_PARAM);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(clearCarriedNotice, []);

  // 指・マウスとキーボードのどちらで操作しているかを覚える。押した直後に判定できるよう、先に受け取る
  useEffect(() => {
    const onPointer = () => {
      pointerInput.current = true;
    };
    const onKey = () => {
      pointerInput.current = false;
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // SC-07-7：チェックして行が隠れたら、次の行（なければ「チェック済みを表示」のスイッチ）へカーソルを移す。
  // D-94：指・マウスで操作したときは画面をスクロールさせない。後ろに未チェックの持ち物がないと
  // 一覧の上のスイッチへ移り、画面が先頭まで飛ぶため（利用者の指示）。キーボードでは移した先を画面に出す
  useEffect(() => {
    const targetId = pendingFocusId.current;
    if (!targetId) return;
    pendingFocusId.current = null;
    document
      .getElementById(targetId)
      ?.focus({ preventScroll: pointerInput.current });
  }, [items, delayedIds, groups, delayedGroupIds, settlingIds]);

  // D-106：空の見出しが隠れるときだけ、その中のカーソルを表示のスイッチへ移す。
  function handleEmptyGroupHideEnd(groupId: number) {
    if (
      showChecked ||
      !groups.some((group) => group.id === groupId && group.is_checked)
    )
      return;
    if (items.some((item) => item.group_id === groupId)) return;
    const section = document.getElementById(sectionId(groupId));
    const active = document.activeElement;
    // 送信中のdisabledでカーソルが外れた場合も、既存の持ち物と同じ移動先に戻す。
    if (!active || active === document.body || section?.contains(active))
      pendingFocusId.current = showCheckedSwitchId;
  }

  // 少し待った後、チェック済みの行が表示から外れる直前に呼ばれる
  function handleHideDelayEnd(itemId: number) {
    const item = items.find((existing) => existing.id === itemId);
    if (!item || !isCheckedHidden(item)) return;

    // D-101：グループの持ち物が全部チェック済みなら、見出しごと隠れる。
    // そのときは、見出しのチェック欄にカーソルがあっても移す。
    const sectionItems = items.filter(
      (existing) => existing.group_id === item.group_id,
    );
    const sectionHides = sectionItems.every((existing) => existing.is_checked);
    const row = document.getElementById(itemCheckboxId(itemId))?.closest("li");
    // D-110：たたんだグループは行を出していないので、見出しのまとめてチェックの後は区切りそのものから探す
    const section =
      item.group_id === null
        ? row?.closest("section")
        : document.getElementById(sectionId(item.group_id));
    // 一括チェックでは、最後の行が隠れる時点まで、見出しにあるフォーカスを保つ。
    const hidesHeadingNow =
      sectionHides &&
      !sectionItems.some(
        (existing) => existing.id !== itemId && isWaitingToHide(existing.id),
      );
    // 未分類には隠れる見出しがなく、入れ物の中に追加欄もあるので、いつも行だけを見る
    // （最後の項目をチェックしてすぐ追加欄で入力していると、1秒後にカーソルを奪って追加欄を閉じていた）
    const area = hidesHeadingNow && item.group_id !== null ? section : row;

    // その行（隠れるグループ）にカーソルがあるとき、またはどこにもないときだけ移す。
    // 待っている間に追加欄など別の所へ移っていたら、そのままにする
    const active = document.activeElement;
    const focusInArea = area && active && area.contains(active);
    const focusLost = !active || active === document.body;
    if (!focusInArea && !focusLost) return;

    // 画面の並びで、隠れる所より後ろにある未チェックの持ち物へ移す。なければ表示のスイッチへ。
    // たたんだグループ（D-110）の持ち物は画面に出ていないので飛ばす
    const displayed = displayOrder();
    // 未分類は見出しがなく、グループの間・上にも分かれる（D-295）ので、隠れる行の次から探す
    const last =
      sectionHides && item.group_id !== null
        ? sectionItems[sectionItems.length - 1]
        : item;
    const next = displayed
      .slice(displayed.indexOf(last) + 1)
      .find(
        (other) =>
          !other.is_checked &&
          (other.group_id === null ||
            !collapsedGroups.collapsed.has(other.group_id)),
      );
    pendingFocusId.current = next
      ? itemCheckboxId(next.id)
      : showCheckedSwitchId;
  }

  // D-254：チェック済みを表示している間にチェックした行が、1秒たって下へ動く直前に呼ばれる。
  // その行にカーソルがあれば、続けてチェックできるよう、後ろにある未チェックの項目へ移す（隠すときと同じ、SC-07-7）。
  // 後ろになければ、動いた行のチェック欄に戻す（行を動かすと、ブラウザがカーソルを外すことがあるため）
  function handleSinkDelayEnd(itemId: number) {
    const item = items.find((existing) => existing.id === itemId);
    // 待っている間に外した・削除した・チェック済みを隠したときは動かない
    if (!item || !item.is_checked || isCheckedHidden(item)) return;

    const row = document.getElementById(itemCheckboxId(itemId))?.closest("li");
    const active = document.activeElement;
    const focusInRow = row && active && row.contains(active);
    const focusLost = !active || active === document.body;
    if (!focusInRow && !focusLost) return;

    const displayed = displayOrder();
    const next = displayed
      .slice(displayed.indexOf(item) + 1)
      .find(
        (other) =>
          !other.is_checked &&
          (other.group_id === null ||
            !collapsedGroups.collapsed.has(other.group_id)),
      );
    pendingFocusId.current = itemCheckboxId(next ? next.id : itemId);
  }

  // SC-07-6・D-295：グループ順に並べ、未分類は置いた場所（グループの上・いちばん下）に入れる。
  // D-254：チェック済みを表示している間は、それぞれの中で未チェックが上・チェック済みが下
  function displayOrder(): PackingListItem[] {
    // 印の比較（indexOf）に使うので、置き場所を直した写しではなく元の項目を返す
    const byId = new Map(items.map((item) => [item.id, item]));
    return listSections(
      groups,
      withShownPlaces(allGroups, groups, items),
    ).flatMap((section) =>
      arrangeChecked(section.items.flatMap((item) => byId.get(item.id) ?? [])),
    );
  }

  function handleAdded(item: PackingListItem, afterId?: number) {
    // D-149：読み直しで先に届いた場合は、二重に項目を足したり順番を変更したりしない。
    setItems((current) => {
      if (current.some((existing) => existing.id === item.id)) return current;
      if (afterId === undefined) return [...current, item];
      const anchor = current.find((existing) => existing.id === afterId);
      if (!anchor || anchor.group_id !== item.group_id)
        return [...current, item].sort(byListOrder);
      // D-241：他の行の値も API-10 の挿入と同じにして、次の追加や並べ替えに使えるようにする。
      return [
        ...current.map((existing) =>
          existing.group_id === item.group_id &&
          byListOrder(existing, anchor) > 0
            ? { ...existing, sort_order: existing.sort_order + 2 }
            : existing,
        ),
        item,
      ].sort(byListOrder);
    });
    clearEmptyGroupCheck(item.group_id);
  }

  function openInlineAddition(item: PackingListItem) {
    if (item.group_id === null) return;
    const groupId = item.group_id;
    // タップで出たキーボードを保つため、改行を処理している間に入力欄を描いてフォーカスする。
    flushSync(() =>
      setInlineAddition({
        groupId,
        after: item.id,
        // D-254：下に並んだチェック済みの項目から続けて追加しても、入力中の欄は元の項目の下に保つ
        // （追加した項目は未チェックなので上の側へ並ぶ）
        shownAfter: sinksBelow(item) ? item.id : undefined,
      }),
    );
    inlineEditor.current?.focusEditor();
  }

  function renderPendingAddition(row: UnsavedItem) {
    return (
      <UnsavedItemRow
        key={row.key}
        item={row}
        onRetry={() => retryUnsavedItem(list.id, row.key)}
        onDiscard={() => discardUnsavedItem(list.id, row.key)}
      />
    );
  }

  // API-34・74（D-161・D-172）：グループと項目をまとめて追加できた。新しいグループは名前付きグループの最後に、
  // 項目は全体の末尾（同じ名前の今あるグループに入れた項目もそのグループの最後）に入った。
  // D-106：空だったグループに項目が入ったら、空のときのチェックの記録は外れる。読み直しで先に届いていた分は二重に足さない
  function applyAddedWithGroups(result: PasteItemsResult | BulkAddResult) {
    const filled = new Set(result.items.map((item) => item.group_id));
    setGroups((current) => [
      ...current.map((group) =>
        filled.has(group.id) ? { ...group, is_checked: false } : group,
      ),
      ...result.groups
        .filter(
          (group) => !current.some((existing) => existing.id === group.id),
        )
        .map((group) => ({ ...group, is_checked: false })),
    ]);
    setItems((current) => [
      ...current,
      ...result.items.filter(
        (item) => !current.some((existing) => existing.id === item.id),
      ),
    ]);
  }

  // D-270：「いつもの」から戻した（チェックを外した）持ち物を、保存できた値で一覧へ戻す。
  // 隠れるのを待っている・下へ動くのを待っている分はやめる。
  // D-272：戻した後のチェックは、すぐでも新しい購入として記録する。外した時刻は覚えない（1分以内の付け直しにしない、D-245）。
  // Laravel がこの通信で戻した項目（returned）を、行と同じ名前で返す。ほかの人が先に戻していた分は入れない。
  // D-280：見た後に買われていて Laravel が戻さなかった項目（bought）は、チェック済みのまま新しい記録に替え、別に返す。
  // D-285：再表示して戻した項目は、一覧に出る。ほかのメンバーが隠していて戻さなかった項目（hidden）も別に返す。
  // D-293：隠したグループの中の項目なら、グループを再表示し、選んでいない項目は個別に隠れる。
  // D-307：写真の新しい項目を隠したグループに足したときも同じ（戻した項目がなくても、グループの再表示だけを行う）
  function applyUnchecked({
    unchecked_items: saved,
    reused_items: reused = [],
    reopened_groups: reopened = [],
    hidden_item_ids: hiddenIds = [],
  }: BulkAddResult): {
    returned: PackingListItem[];
    bought: PackingListItem[];
    hidden: PackingListItem[];
  } {
    if (saved.length === 0 && reopened.length === 0) {
      return { returned: [], bought: [], hidden: [] };
    }
    // D-302：Laravel が返した状態に替えるので、その項目のまだ送っていないチェックは送らない
    dropUnsentChecks(
      list.id,
      "item",
      saved.map((item) => item.id),
    );
    const savedById = new Map(saved.map((item) => [item.id, item]));
    const result = splitReturned(
      allItems.map((item) =>
        withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
      ),
      saved,
      reused,
      hiddenIds,
    );
    for (const item of saved) {
      if (item.is_checked) continue;
      cancelHide(item.id);
      cancelSink(item.id);
      groupCheckUndo.current.delete(item.group_id);
      recentUnchecks.current.delete(item.id);
    }
    // D-106：再表示した項目が、空に見えていたグループに入るので、空のときのチェックの記録を外す（Laravel も外す）
    for (const { id, was_hidden } of reused) {
      if (was_hidden) clearEmptyGroupCheck(savedById.get(id)?.group_id ?? null);
    }
    for (const { id } of reopened) {
      forgetReopenedGroup(id);
      // たたんだまま再表示すると、選んだ項目が見えないので開く
      collapsedGroups.set(id, false);
    }
    setGroups((current) => withGroupsReopened(current, reopened));
    setItems((current) =>
      withOthersHidden(
        current,
        reopened,
        reused.map(({ id }) => id),
      ).map((existing) => {
        const latest = savedById.get(existing.id);
        return latest ? keepOmittedFields(latest, existing) : existing;
      }),
    );
    // ほかのメンバーが先にグループを隠した・再表示していて、この画面のグループの状態が古い。合図を待たずに読み直す
    const stillHiddenGroup = (groupId: number | null) =>
      allGroups.some((group) => group.id === groupId && group.is_hidden) &&
      !reopened.some((group) => group.id === groupId);
    if (
      hiddenIds.length > 0 ||
      saved.some((item) => stillHiddenGroup(item.group_id))
    ) {
      syncNow();
    }
    return result;
  }

  // 「選んで追加」（API-34）と、そこからの写真の読み取り（API-101、D-307）で追加できた。
  // SC-08-6・SC-22-10：成功したらパネルを閉じて SC-07 に足す。項目は並びのとおりに末尾へ、グループの項目は同じ名前の
  // グループの最後か新しいグループに入った（D-172）。
  // D-271：戻した項目は「元に戻す」を添えて知らせる（新しく足した分は戻さない）。
  // D-280：見た後に買われていて戻さなかった項目も知らせる。D-285：ほかのメンバーが隠していて戻さなかった項目も知らせる
  function handlePanelAdded(result: BulkAddResult, fromPhoto: boolean) {
    setPanelOpen(false);
    const reused = result.reused_items ?? [];
    const reopened = result.reopened_groups ?? [];
    // D-308：返事が届かずに写真の追加を送り直して、前の分がもう登録されていた。結果は空で返るので、読み直して出す
    if (
      fromPhoto &&
      result.items.length === 0 &&
      result.unchecked_items.length === 0
    ) {
      syncNow();
      return;
    }
    const intoHiddenGroup = result.items.filter(
      (item) =>
        inHiddenGroup(item) &&
        !reopened.some((group) => group.id === item.group_id),
    ).length;
    applyAddedWithGroups(result);
    const { returned, bought, hidden } = applyUnchecked(result);
    // D-289：知らせが消えた後も、「選んで追加」の「追加済み」の行から取り消せるように覚える
    rememberReuses(result.unchecked_items, reused, reopened);
    // D-307：写真から足すと、隠したグループは再表示される。この画面だけが隠れたままなのは、ほかのメンバーが
    // 先に再表示していたとき。合図を待たずに読み直す
    if (fromPhoto && intoHiddenGroup > 0) syncNow();
    const text = fromPhoto
      ? photoAddedNotice(
          reuseText,
          result.items.length,
          returned,
          bought,
          hidden,
        )
      : // D-250：隠したグループに入った項目は見えないので、知らせる
        `${reuseNotice(reuseText, returned, bought, result.items.length, hidden)}${hiddenGroupNotice(intoHiddenGroup)}`;
    if (returned.length > 0) {
      setRestoreError(null);
      // 「元に戻す」は、Laravel が返した戻す前の状態へ戻す（D-285）
      setNotice({
        text,
        recheck: reused,
        undoLabel:
          fromPhoto && result.items.length > 0
            ? `リストにあった${returned.length}件を元に戻す`
            : undefined,
      });
    } else if (text !== "") {
      setNotice(text);
    }
  }

  // D-283（利用者の指示）：チェックの履歴を消した後の項目（API-97）を、一覧へ反映する。
  // 「選んで追加」の「追加済み」の行から追加を取り消した後の項目（D-289、API-11）も同じ。
  // 消してもチェックは変わらない（D-288）。ほかのメンバーが先に外していたら行が未チェックへ戻るので、
  // 隠れるのを待っている・下へ動くのを待っている分はやめる。
  // 前回の日時・1つ前・普段の購入間隔が変わり、「いつもの」「最近買ったもの」「買い足し候補」・追加欄の候補も、この値から出し直される
  function applyHistoryChange(saved: PackingListItem) {
    if (!saved.is_checked) {
      cancelHide(saved.id);
      cancelSink(saved.id);
      groupCheckUndo.current.delete(saved.group_id);
      recentUnchecks.current.delete(saved.id);
    }
    setItems((current) =>
      current.map((existing) =>
        existing.id === saved.id
          ? keepOmittedFields(saved, existing)
          : existing,
      ),
    );
  }

  // D-271・D-272（利用者が案から選んだ）：戻した項目を、チェック済みに戻す。1件ずつ押したチェックと同じ順番で API-11 を送るが、
  // undo_reuse を添えるので、前回のチェックと履歴は変わらない（新しい購入にしない）。画面も記録を変えずにチェックだけ付ける。
  // D-285（利用者の指示）：項目ごとに、戻す前の状態（Laravel が返した reused）へ戻す。隠していた項目は隠した状態へ、
  // チェック済みだった項目はチェック済みへ。隠していて未チェックだった項目は、隠した状態へ戻すだけ。
  // D-293：再表示したグループは、見えている項目がなくなったら、最後の1件の保存でグループごと隠した状態へ戻る。
  // 戻した後にチェックした・隠した・消した項目は、そのまま。キーボードで押したときは、押したボタンが消えるので「選んで追加」へカーソルを移す
  function handleRecheckUsual(reused: ReusedItem[]) {
    setNotice(null);
    for (const { id } of reused) forgetReuse(id);
    if (!pointerInput.current) pendingFocusId.current = savedItemsButtonId;
    setGroupCheckError(null);
    const closing: number[] = [];
    for (const entry of reused) {
      const { id, was_checked, was_hidden } = entry;
      const item = items.find((candidate) => candidate.id === id);
      if (!item || item.is_checked) continue;
      // D-302：戻した後に付けて外し、その外したチェックをまだ送れていない項目も、そのまま（後から送る分と食い違わせない）
      if (unsentCheckOf(list.id, "item", item.id)) continue;
      const reopened = reopenedGroupOf(item, entry);
      if (reopened) closing.push(reopened.id);
      if (!was_checked) {
        if (was_hidden) undoUnhide(item, reopened);
        continue;
      }
      recentUnchecks.current.delete(item.id);
      if (was_hidden) {
        // 隠した状態へ戻る行は一覧から外れるので、隠す・下へ動かすのを待たない
        cancelHide(item.id);
        cancelSink(item.id);
        groupCheckUndo.current.delete(item.group_id);
        setItems((current) =>
          current.map((existing) =>
            existing.id === item.id
              ? { ...existing, is_checked: true, is_hidden: true }
              : existing,
          ),
        );
      } else {
        handleChanged({ ...item, is_checked: true });
      }
      const pending = pendingItemChecks.current.get(item.id);
      if (pending) {
        pending.wanted = true;
        pending.shownCheckedAt = item.last_checked_at;
        pending.undoReuse = true;
        pending.undoHidden = was_hidden;
        pending.reopened = reopened;
        continue;
      }
      pendingItemChecks.current.set(item.id, {
        wanted: true,
        before: item,
        shownCheckedAt: item.last_checked_at,
        undoReuse: true,
        undoHidden: was_hidden,
        reopened,
      });
      enqueueItemSave(list.id, () => saveItemCheck(item.id));
    }
    if (closing.length > 0) {
      // 上の保存がすべて終わったら（保存は押した順に1つずつ）、Laravel の答えのとおりに出す
      setClosingGroupIds(closing);
      enqueueItemSave(list.id, async () => setClosingGroupIds([]));
    }
  }

  // D-293：取り消した結果、Laravel がグループごと隠した状態へ戻していたら、画面もそろえる
  function applyGroupHiddenAgain(
    saved: UndoReuseResult,
    reopened: ReopenedGroup | undefined,
  ) {
    if (!reopened || !saved.is_group_hidden) return;
    forgetReopenedGroup(reopened.id);
    setGroups((current) => withGroupHiddenAgain(current, reopened));
    setItems((current) => withOthersShown(current, reopened));
  }

  // D-285：再表示して戻した未チェックの項目を、隠した状態へ戻す（「元に戻す」）。チェックは変えない。
  // undo_reuse を添えるので、ほかのメンバーが先に変えていたら Laravel は隠さない。そのときは行を出したまま知らせる
  function undoUnhide(
    item: PackingListItem,
    reopened: ReopenedGroup | undefined,
  ) {
    const reused = { was_checked: false, was_hidden: true };
    const setHidden = (hidden: boolean) =>
      setItems((current) =>
        current.map((existing) =>
          existing.id === item.id
            ? { ...existing, is_hidden: hidden }
            : existing,
        ),
      );
    setHidden(true);
    enqueueItemSave(list.id, async () => {
      try {
        const saved = await clientApi<UndoReuseResult>(`/items/${item.id}`, {
          method: "PATCH",
          body: undoReuseBody(reused, reopened),
        });
        if (isReuseUndone(saved, reused)) {
          applyGroupHiddenAgain(saved, reopened);
          return;
        }
        setItems((current) =>
          current.map((existing) =>
            existing.id === item.id
              ? keepOmittedFields(saved, existing)
              : existing,
          ),
        );
        setGroupCheckError(UNDO_REUSE_REFUSED_MESSAGE);
      } catch (failure) {
        setHidden(false);
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) router.refresh();
        else setGroupCheckError(hiddenErrorMessage(failure));
      }
    });
  }

  // D-277（利用者が案から選んだ）：追加欄の候補を押した。新しい項目を作らずに、その項目のチェックを外して戻す
  // （「いつもの」と同じ API-34 の item_ids。戻すだけなら版は比べないので、base_revision は形だけ送る）。
  // D-281（利用者の指示）：足せたときは何も出さない（続けて打つ邪魔をしない）。足せなかった理由だけを返し、
  // 追加欄の上に出す（入力中は画面下の通知がキーボードに隠れる）。
  // D-146：付けたばかりのチェックを送り終えてから外す（後から届いて付け直さないように）
  // D-285・D-293：隠した項目（隠したグループの中の項目も）の候補は、再表示もする（unhide_item_ids）
  async function handleReturnPurchase(itemId: number): Promise<string | null> {
    const shown = reusable.find((item) => item.id === itemId);
    const shownCheckedAt = shown?.last_checked_at ?? null;
    setReturningIds((current) => new Set(current).add(itemId));
    try {
      // D-302：まだ送っていないチェックがあれば、先に送ってみる（その結果も下で待つ）
      flushUnsentChecks(list.id);
      await waitForItemSaves(list.id);
      // 付けたばかりのチェックが保存できなかったときは、画面でも外れた（理由は画面下に出ている）。
      // Laravel にもチェックがないので、戻す通信は送らない
      if (isFailedCheck(itemId, shownCheckedAt)) return null;
      const result = await clientApi<BulkAddResult>(
        `/lists/${list.id}/items/bulk`,
        {
          method: "POST",
          body: {
            saved_item_ids: [],
            item_ids: [itemId],
            // D-280：候補に出していた前回のチェックも送る（その後に買われていたら、Laravel が戻さない）。
            // 付けたばかりで保存の前だった項目は、上で保存を待ったので、保存できた日時を送る
            item_last_checked_ats: [savedCheckedAt(itemId, shownCheckedAt)],
            unhide_item_ids: shown?.is_hidden ? [itemId] : [],
            base_revision: 0,
          },
        },
      );
      const { bought, hidden } = applyUnchecked(result);
      // 戻さなかった理由（見た後に買われていた D-280・ほかのメンバーが隠していた D-285）は、失敗の理由と同じ場所に出す
      return reuseNotice(reuseText, [], bought, 0, hidden) || null;
    } catch (failure) {
      if (redirectIfAuthError(failure)) return null;
      if (isNotFound(failure)) {
        router.refresh();
        return null;
      }
      return failure instanceof ApiError && failure.code === "validation_error"
        ? RETURN_PURCHASE_GONE_MESSAGE
        : itemErrorMessage(failure);
    } finally {
      setReturningIds((current) => {
        const next = new Set(current);
        next.delete(itemId);
        return next;
      });
    }
  }

  // D-277・D-286：追加欄に出す候補。保存中・失敗した名前の編集は行と同じく書いた内容で比べる。
  // D-285・D-293：隠した項目も、隠したグループの中の項目も出す。
  // D-290：くり返し使うリストでなければ、隠した項目だけを出す。
  // 戻している途中の項目は出さない（2回押して送らない）
  const purchases = {
    suggest: (input: string) => {
      const candidates = reusable
        .filter((item) => !returningIds.has(item.id))
        .map((item) =>
          withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
        );
      return purchaseSuggestions(
        allGroups,
        recurring ? candidates : hiddenToReturn(candidates),
        input,
      ).map(({ item, groupName, added }) => ({
        id: item.id,
        name: item.name,
        memo: item.memo,
        hidden: item.is_hidden,
        groupName,
        lastChecked: lastChecked(item.last_checked_at, today),
        added,
      }));
    },
    onReturn: handleReturnPurchase,
  };

  // API-74・D-161：貼り付けた文からまとめて追加できた。
  function handlePasted(result: PasteItemsResult) {
    const row = pastedRowRef();
    flushSync(() => setPasted(null));
    applyAddedWithGroups(result);
    const intoHidden = result.items.filter(inHiddenGroup).length;
    const hidden = result.items.filter(
      (item) => isCheckedHidden(item) && !inHiddenGroup(item),
    ).length;
    setNotice(
      result.items.length > 0
        ? `${result.items.length}件を追加しました。${hidden > 0 ? `チェック済みの${hidden}件は隠れています。` : ""}${hiddenGroupNotice(intoHidden)}`
        : `グループを${result.groups.length}つ作りました。`,
    );
    row.current?.finishPaste();
  }

  // D-250：貼り付け（API-74）・保存したグループ（API-34）は、同じ名前の隠したグループにも入れる（Laravel が名前で探す）。
  // 入った項目は見えないので、知らせる
  function inHiddenGroup(item: PackingListItem) {
    return (
      item.group_id !== null &&
      allGroups.some((group) => group.id === item.group_id && group.is_hidden)
    );
  }

  // D-247：貼り付けた追加欄（一覧の下か、グループの中か）。ダイアログを閉じた後の続きは、その欄で行う
  function pastedRowRef() {
    return pasted?.groupId == null ? addItemRow : inlineEditor;
  }

  // API-11 の成功後に呼ばれる。保存できた値で更新するので、隠す・戻すのも保存できてから（D-94）
  function handleChanged(item: PackingListItem) {
    const before = items.find((existing) => existing.id === item.id);
    if (before && before.is_checked !== item.is_checked) {
      groupCheckUndo.current.delete(item.group_id);
    }
    // チェック済みを隠しているときは1秒見せてから隠し、表示しているときは1秒たってから下へ動かす（D-94・D-254）
    if (before && !before.is_checked && item.is_checked) {
      if (isCheckedHidden(item)) hideLater(item.id);
      else sinkLater(item.id);
    }
    // 外したら待たずに戻す（表示しているときは、すぐ未チェックの側へ戻る）
    if (!item.is_checked) {
      cancelHide(item.id);
      cancelSink(item.id);
    }

    setItems((current) =>
      current.map((existing) =>
        existing.id === item.id ? keepOmittedFields(item, existing) : existing,
      ),
    );
  }

  // API-13：このリストのチェックを全部外した。持ち物・順番はそのまま
  // F-35・D-119：読み直した最新の内容（API-07）で、画面の状態を置き換える。
  // 自分の操作の送信中・ドラッグ中には呼ばれない（useRemoteListSync が待たせる）。
  // 入力の途中の文字・チェック済みの表示・たたんだグループは、この画面の状態なので変えない
  function applyRemoteList(latest: PackingListDetail) {
    if (latest.is_owner) {
      rememberPublishedList(latest.id, latest.public_list_id);
      rememberShareLink(
        latest.id,
        latest.share_token !== null && !latest.moderated_at,
      );
      rememberMemberCount(latest.id, latest.member_count);
      rememberInvitation(latest.id, latest.invite_token !== null);
    }
    // D-302：まだ送っていないチェックは、読み直した内容の上に重ねて出す（通信が戻るまで消さない）。
    // ほかのメンバーが消した項目の分は手放し、同じ状態になっていた項目は、その記録のまま出す
    reconcileUnsentChecks(list.id, latest);
    const shown = withUnsentChecks(list.id, latest);
    setItems(shown.items);
    setGroups(shown.groups);
    // D-293：ほかのメンバーがグループごと隠した。その後の取り消しで、古い状態へ戻さない
    for (const group of latest.groups) {
      if (group.is_hidden) forgetReopenedGroup(group.id);
    }
    setMeta({
      title: latest.title,
      description: latest.description,
      category: latest.category,
      is_recurring: latest.is_recurring,
      is_recurring_chosen: latest.is_recurring_chosen,
    });
    setIsPublic(latest.is_public);
    setPublicListId(latest.public_list_id);
    setPublicUpdatedAt(latest.public_updated_at);
    setModerated(Boolean(latest.moderated_at));
    setShareToken(latest.share_token);
    setMemberCount(latest.member_count);
    setMembers(latest.members ?? []);
    setCanReadPhoto(latest.can_use_ai === true);
    setIsFakeAi(latest.is_fake_ai === true);
    setInvite(
      latest.invite_token && latest.invite_expires_at
        ? {
            invite_token: latest.invite_token,
            invite_expires_at: latest.invite_expires_at,
          }
        : null,
    );
    // 選ぶ表示の間に、ほかのメンバーが消した持ち物・グループを、選んだままにしない
    const itemIds = new Set(latest.items.map((item) => item.id));
    const groupIds = new Set(latest.groups.map((group) => group.id));
    setSelectedItemIds((current) => keepExisting(current, itemIds));
    setSelectedGroupIds((current) => keepExisting(current, groupIds));
  }

  // D-146：「←」で戻った後の読み直し（router.refresh）などで、新しい内容が届いたら画面に取り込む。
  // 部品を作り直さない変更（チェック・ほかのメンバーの変更）も、戻った画面に反映するため。
  // 自分の保存の途中に届いた内容は、保存の前の古い内容のことがあるので、保存が終わってから読み直す
  const receivedList = useRef(list);
  const onListReceived = useEffectEvent((latest: PackingListDetail) => {
    if (mutationSnapshot().pending > 0) {
      const stop = onMutationsSettled(() => {
        stop();
        router.refresh();
      });
      return;
    }
    applyRemoteList(latest);
  });
  useEffect(() => {
    if (receivedList.current === list) return;
    receivedList.current = list;
    onListReceived(list);
  }, [list]);

  // D-304：通信できないときに同じ画面を出すための、どのリストでも使うもの。端末に覚えた内容で出している間は書かない
  useEffect(() => {
    if (!offline) saveOffline("common", { categories, realtime });
  }, [offline, categories, realtime]);

  // D-198：中身（チェックを除く）の印。変わったら、その時刻を自分のリスト一覧の更新日の並びに使う
  const contentMark = useRef<string | null>(null);
  // D-148：画面に出している内容を覚えておき、使い回した画面を開き直したときに、そこから始める（メモリだけ）。
  // D-198：自分のリスト一覧（SC-05）も、戻ったときにここから件数・名前・新しく作ったリストを出す
  useEffect(() => {
    // D-250：隠すときは更新日時を変えない（D-25 のチェックと同じ）ので、中身の印には全部を入れて、隠しても変えない
    const mark = contentMarkOf(meta, allGroups, allItems);
    const changed =
      contentMark.current !== null && contentMark.current !== mark;
    contentMark.current = mark;
    const seen: PackingListDetail = {
      ...list,
      items: allItems,
      groups: allGroups,
      title: meta.title,
      description: meta.description,
      category: meta.category,
      is_recurring: meta.is_recurring,
      is_recurring_chosen: meta.is_recurring_chosen,
      is_public: isPublic,
      public_list_id: publicListId,
      public_updated_at: publicUpdatedAt,
      moderated_at: moderated
        ? (list.moderated_at ??
          initial.moderated_at ??
          new Date().toISOString())
        : null,
      share_token: shareToken,
      member_count: memberCount,
      members,
      can_use_ai: canReadPhoto,
      is_fake_ai: isFakeAi,
      invite_token: invite?.invite_token ?? null,
      invite_expires_at: invite?.invite_expires_at ?? null,
    };
    rememberList(snapshotAt, seen, changed ? new Date().toISOString() : null);
    saveOfflineList(seen);
  }, [
    snapshotAt,
    list,
    initial,
    allItems,
    allGroups,
    meta,
    isPublic,
    publicListId,
    publicUpdatedAt,
    moderated,
    shareToken,
    memberCount,
    members,
    canReadPhoto,
    isFakeAi,
    invite,
  ]);

  function handleChecksReset() {
    groupCheckUndo.current.clear();
    recentUnchecks.current.clear();
    // D-302：全部外せたので、まだ送っていないチェックは送らない
    dropUnsentChecks(list.id);
    for (const group of groups) {
      cancelGroupHide(group.id);
      emptyGroupCheckVersions.current.set(
        group.id,
        (emptyGroupCheckVersions.current.get(group.id) ?? 0) + 1,
      );
    }
    setGroups((current) =>
      current.map((group) => ({ ...group, is_checked: false })),
    );
    // D-122・D-130：前回の日付とチェックした人は残る（行の「前回」とチェックの履歴に出す、D-264）
    setItems((current) =>
      current.map((item) => ({ ...item, is_checked: false })),
    );
  }

  // SC-07-10・D-140（利用者の指示）：押した時点で削除を確定し、確認せずに一覧から外す。
  // D-150（利用者が案から選んだ）：持ち物1件の削除（「…」の削除・左スワイプ・名前とメモを全部消して確定、D-144）は、
  // 押した瞬間に一覧から外し、削除（API-12）はチェック・編集と同じ順番で裏で送る。失敗したら元の位置に戻し、
  // その行の下に理由を出す（自動では送り直さない）。
  // D-255（利用者が案から選んだ）：削除できてから、画面下に「元に戻す」付きの通知を5秒出す（保存の前に「削除しました」と出さない）
  function handleDeleteItem(item: PackingListItem, fromHidden = false) {
    const index = allItems.findIndex((existing) => existing.id === item.id);
    // 消す持ち物の、まだ送っていない名前・メモの編集は送らない
    discardItemEdit(list.id, item.id);
    setDeleteError(list.id, item.id, null);
    setItems((current) =>
      current.filter((existing) => existing.id !== item.id),
    );
    enqueueItemSave(list.id, async () => {
      try {
        const result = await clientApi<ItemDeleteResult>(`/items/${item.id}`, {
          method: "DELETE",
        });
        // D-136：公開内容は写しなので、持ち物を消しても公開は変わらない（D-51をやめた）
        setIsPublic(result.is_public);
        // D-255：続けて消したときは、最後の1件の通知に置き換える
        setRestoreError(null);
        setNotice({ text: `「${item.name}」を削除しました。`, restore: item });
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        setItems((current) =>
          current.some((existing) => existing.id === item.id)
            ? current
            : index < 0
              ? [...current, item]
              : [...current.slice(0, index), item, ...current.slice(index)],
        );
        // D-257：「隠した項目・グループ」の一覧から消したときは一覧に行がないので、理由は画面下に出す（隠す・再表示の失敗と同じ）
        if (fromHidden) setGroupCheckError(itemErrorMessage(failure));
        else setDeleteError(list.id, item.id, itemErrorMessage(failure));
      }
    });
  }

  // D-255：削除した項目を戻す（API-25）。押した瞬間に消す前の行を出し、戻す処理は削除と同じ順番で裏で送る。
  // Laravel は削除前の所属・番号のまま戻す（番号が振り直されていれば一番下、グループが消えていれば未分類、D-31）ので、
  // 応答の所属・番号に合わせる。チェックや表示名は、消す前に画面にあったものを使う（API-25 は表示名を返さない）
  function handleRestoreItem(item: PackingListItem) {
    setNotice(null);
    setRestoreError(null);
    setItems((current) =>
      current.some((existing) => existing.id === item.id)
        ? current
        : [...current, item].sort(byListOrder),
    );
    clearEmptyGroupCheck(item.group_id);
    // チェック済みの項目は、チェック済みを表示している間にしか消せない。最後の1件を消すと表示が自動で切れるので、
    // 戻した項目が隠れたままにならないよう表示も戻す。D-257：「隠した項目・グループ」の一覧から消した項目は隠れたまま戻るので変えない
    if (item.is_checked && !item.is_hidden) setShowChecked(true);
    // キーボードで押したときは、押したボタンが消えるので、戻した行のチェック欄（隠した項目は「隠した項目・グループ」のボタン）へカーソルを移す
    if (!pointerInput.current)
      pendingFocusId.current = item.is_hidden
        ? hiddenToggleId
        : itemCheckboxId(item.id);
    enqueueItemSave(list.id, async () => {
      try {
        const saved = await clientApi<PackingListItem>(
          `/items/${item.id}/restore`,
          { method: "POST" },
        );
        const restored = {
          ...item,
          group_id: saved.group_id,
          sort_order: saved.sort_order,
        };
        // 送っている間に読み直しで行が消えていても、戻せたので出し直す
        setItems((current) =>
          [
            ...current.filter((existing) => existing.id !== item.id),
            restored,
          ].sort(byListOrder),
        );
        if (saved.group_id !== item.group_id)
          clearEmptyGroupCheck(saved.group_id);
      } catch (failure) {
        setItems((current) =>
          current.filter((existing) => existing.id !== item.id),
        );
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        setRestoreError(itemErrorMessage(failure));
      }
    });
  }

  // D-150：名前・メモを確定したら、保存を待たずに行へ出し、保存（API-11）は裏で送る（unsavedEdits）
  function handleEditItem(item: PackingListItem, body: ItemEditBody) {
    setDeleteError(list.id, item.id, null);
    saveItemEdit(list.id, item.id, body);
  }

  // D-150：名前・メモを保存できた。チェック・前回の日付は、その後に押したかもしれないので画面のまま（D-146）
  function handleEdited(saved: PackingListItem) {
    setItems((current) =>
      current.map((item) =>
        item.id === saved.id
          ? {
              ...item,
              name: saved.name,
              memo: saved.memo,
              // D-223：変えた人も、保存できてから自分の表示名に替える
              edited_by: keepOmittedFields(saved, item).edited_by,
            }
          : item,
      ),
    );
  }

  function handleEditFailed(failure: unknown) {
    if (redirectIfAuthError(failure)) return;
    if (isNotFound(failure)) router.refresh();
  }

  function handleDragStart({ active }: DragStartEvent) {
    if (isSectionId(active.id)) {
      setDraggingGroup(true);
      return;
    }
    setDraggingItemId(Number(active.id));
  }

  // F-24・D-98：別グループへ入った時点で空行を移し、その中では通常の並べ替えで周りをずらす。
  // API-19、09_バリデーション16・32行Jメモ（V-10・V-17）と38〜45行Jメモ（C-01〜08）を確認。
  function handleDragOver({ active, over, activatorEvent }: DragOverEvent) {
    if (isSectionId(active.id)) return;
    const current = applyItemDragPreview(items, itemPreviewRef.current);
    const activeItem = current.find((item) => item.id === active.id);
    if (!over || !activeItem || active.id === over.id) return;
    const to = sectionOfTarget(over);
    if (to === undefined || to === sectionOf(activeItem)) return;

    const overItem = current.find((item) => item.id === over.id);
    const before = dropsBefore(active, over, activatorEvent);
    const place = placeOfSection(to);
    const moved = moveItemTo(
      current,
      activeItem.id,
      place,
      (item) => sectionOf(item) === to,
      anchorOnSameSide(
        current,
        activeItem,
        to,
        overItem ? { id: overItem.id, before } : null,
      ),
    );
    const preview = {
      itemId: activeItem.id,
      place,
      itemIds: moved.map((item) => item.id),
    };
    itemPreviewRef.current = preview;
    setItemPreview(preview);
  }

  function clearDragState() {
    itemPreviewRef.current = null;
    setItemPreview(null);
    setDraggingItemId(null);
    setDraggingGroup(false);
  }

  // 仮表示は保存済みitemsと分け、Esc・対象外へのドロップでは通信せず元へ戻す。
  async function handleDragEnd({ active, over, activatorEvent }: DragEndEvent) {
    const current = applyItemDragPreview(items, itemPreviewRef.current);
    clearDragState();
    if (!over) return;

    if (isSectionId(active.id)) {
      if (active.id !== over.id) await saveGroupOrder(active.id, over.id);
      return;
    }

    const original = items.find((item) => item.id === active.id);
    const activeItem = current.find((item) => item.id === active.id);
    if (!original || !activeItem) return;
    const target =
      active.id === over.id ? sectionOf(activeItem) : sectionOfTarget(over);
    if (target === undefined) return;
    const inTarget = (item: PackingListItem) => sectionOf(item) === target;
    const place = placeOfSection(target);
    const overItem = current.find((item) => item.id === over.id);

    let moved = current;
    if (!inTarget(activeItem)) {
      moved = moveItemTo(
        current,
        activeItem.id,
        place,
        inTarget,
        anchorOnSameSide(
          current,
          activeItem,
          target,
          overItem
            ? {
                id: overItem.id,
                before: dropsBefore(active, over, activatorEvent),
              }
            : null,
        ),
      );
    } else if (overItem && active.id !== over.id) {
      moved = reorderVisibleItems(
        current,
        current.filter((item) => inTarget(item) && isVisibleItem(item)),
        activeItem.id,
        overItem.id,
      );
    }

    const changedSection = !inTarget(original);
    if (showChecked && inTarget(activeItem)) {
      // D-254：チェック済みを表示している間は、画面の並び（未チェックが上・チェック済みが下）で置いた位置を決め、
      // 同じ側の隣の項目を目印にして全体の順番へ移す。反対側へ置いたときは、同じ側の端に並べる。
      // 別のグループへ入れてから、そのグループの中で動かして離したときも同じ
      const display = arrangeChecked(current.filter(inTarget));
      const from = display.findIndex((item) => item.id === original.id);
      const to = overItem
        ? display.findIndex((item) => item.id === overItem.id)
        : -1;
      const placed =
        from >= 0 && to >= 0 ? arrayMove(display, from, to) : display;
      const index = placed.findIndex((item) => item.id === original.id);
      const sameSide = (item: PackingListItem) =>
        item.id !== original.id && sinksBelow(item) === sinksBelow(original);
      const next = placed.slice(index + 1).find(sameSide);
      const previous = placed.slice(0, index).reverse().find(sameSide);
      const anchor = next
        ? { id: next.id, before: true }
        : previous
          ? { id: previous.id, before: false }
          : null;
      // 同じ側にほかの項目がなければ、同じグループでは並びは変わらず、別のグループならその最後へ入れる
      if (!anchor && !changedSection) return;
      moved = moveItemTo(items, original.id, place, inTarget, anchor);
    } else if (!changedSection) {
      // D-95：別グループから戻った場合も、隠れた持ち物と他グループの位置は元のままにする。
      const inGroup = visibleItems.filter(inTarget);
      const previewGroup = moved.filter(
        (item) => inTarget(item) && isVisibleItem(item),
      );
      const newIndex = previewGroup.findIndex(
        (item) => item.id === activeItem.id,
      );
      const anchor = inGroup[newIndex];
      if (!anchor) return;
      moved = reorderVisibleItems(items, inGroup, activeItem.id, anchor.id);
    }
    if (
      !changedSection &&
      moved.every((item, index) => item.id === items[index]?.id)
    ) {
      return;
    }
    // D-295：未分類の同じ場所にある隣の項目と、置き場所をそろえる
    moved = withNeighborPlace(
      moved,
      original.id,
      (item) => item.id !== original.id && inTarget(item),
    );
    const placed = moved.find((item) => item.id === original.id);
    if (!placed) return;
    const changedPlace =
      placed.group_id !== original.group_id ||
      placed.above_group_id !== original.above_group_id;
    await saveItemOrder(
      arrangeUngrouped(allGroups, withHiddenItems(moved)).map(
        (item, index) => ({ ...item, sort_order: index + 1 }),
      ),
      changedPlace
        ? {
            item_id: placed.id,
            group_id: placed.group_id,
            // グループの中・いちばん下の未分類では省く
            ...(placed.above_group_id !== null && {
              above_group_id: placed.above_group_id,
            }),
          }
        : undefined,
    );
  }

  // D-98：グループの見出しを動かして、中の持ち物ごとグループの順番を変える（API-36）。
  // D-101：表示中のグループが占める位置だけを入れ替え、隠したグループの位置は保つ。API-36 には全グループのIDを送る
  // D-295：グループの間・上に置いた未分類の項目はその場に残し、置き場所の変わった項目を一緒に送る
  async function saveGroupOrder(activeId: string, overId: string | number) {
    const from = sortBlocks.findIndex((block) => blockId(block) === activeId);
    const to = sortBlocks.findIndex((block) => blockId(block) === overId);
    if (from < 0 || to < 0 || from === to) return;

    // D-250：隠したグループの位置も保ち、API-36 には全部のグループのIDを送る
    const before = { groups: allGroups, items: allItems };
    const next = moveGroupBlock(allGroups, allItems, sortBlocks, from, to);
    setGroups(next.groups);
    setItems(next.items);
    setReordering(true);
    setReorderError(null);
    try {
      await clientApi<void>(`/lists/${list.id}/groups/order`, {
        method: "PATCH",
        body: {
          group_ids: next.groups.map((group) => group.id),
          ...(next.moved.length > 0 && {
            placements: next.moved.map((item) => ({
              item_id: item.id,
              above_group_id: item.above_group_id,
            })),
          }),
        },
      });
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      setGroups(before.groups);
      setItems(before.items);
      setReorderError(groupOrderErrorMessage(failure));
    } finally {
      setReordering(false);
    }
  }

  // D-250：見えている項目を並べ替えた順に、隠した項目を元の位置のまま戻す（API-19 には全部の項目のIDを送る）
  function withHiddenItems(movedVisible: PackingListItem[]): PackingListItem[] {
    const queue = [...movedVisible];
    const shownIds = new Set(movedVisible.map((item) => item.id));
    return allItems.map((item) =>
      shownIds.has(item.id) ? (queue.shift() ?? item) : item,
    );
  }

  async function saveItemOrder(
    moved: PackingListItem[],
    move?: {
      item_id: number;
      group_id: number | null;
      above_group_id?: number | null;
    },
  ) {
    const before = allItems;
    setItems(moved);
    setReordering(true);
    setReorderError(null);
    // D-122：チェック済みの持ち物を、チェック済みを隠しているグループへ出すと隠れる。
    // 置いた直後に消えると分かりにくいので、チェックしたときと同じく少しだけ見せてから隠す（D-94）
    const movedItem = move && moved.find((item) => item.id === move.item_id);
    if (movedItem && isCheckedHidden(movedItem)) {
      hideLater(movedItem.id);
    }
    try {
      await clientApi<void>(`/lists/${list.id}/items/order`, {
        method: "PATCH",
        body: { item_ids: moved.map((item) => item.id), ...(move && { move }) },
      });
      if (move) clearEmptyGroupCheck(move.group_id);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      setItems(before);
      setReorderError(reorderErrorMessage(failure));
    } finally {
      setReordering(false);
    }
  }

  // D-166（利用者が案から選んだ）：項目の「…」の「グループにする」（API-75）。項目の名前で空のグループを作り、
  // 項目は見出しに変わるので一覧から外す。中へ入れるのは長押しで行う。グループの中の項目ならそのグループのすぐ下、
  // グループの間・上に置いた未分類の項目ならその場所（D-295）、いちばん下の未分類なら名前付きグループの最後に出る（サーバーと同じ置き方）。
  // 名前・チェックの保存が途中なら、それを送ってから送る（同じ順番の列、D-150）。保存できてから表示を変える
  function handleConvertToGroup(item: PackingListItem) {
    const from = item.group_id;
    setReordering(true);
    setReorderError(null);
    enqueueItemSave(list.id, async () => {
      try {
        const result = await clientApi<ItemToGroupResult>(
          `/items/${item.id}/convert-to-group`,
          { method: "POST" },
        );
        cancelHide(item.id);
        // D-106：新しいグループのチェックは付いていない
        const created = { ...result.group, is_checked: false };
        setGroups((current) => {
          const after = current.findIndex((group) => group.id === from);
          const before = current.findIndex(
            (group) => group.id === item.above_group_id,
          );
          const at =
            after >= 0 ? after + 1 : before >= 0 ? before : current.length;
          return [...current.slice(0, at), created, ...current.slice(at)];
        });
        setItems((current) =>
          withItemTurnedIntoGroup(
            arrangeUngrouped(allGroups, current),
            item,
            created.id,
          ),
        );
        setNotice(`「${result.group.name}」をグループにしました。`);
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        setReorderError(convertErrorMessage(failure));
      } finally {
        setReordering(false);
      }
    });
  }

  // D-166：見出しの「…」の「項目にする」（API-76）。見出しを項目にしてグループに入っていない項目の最後に置き、
  // 中の項目をチェックのまま、元の順でその後ろへ移す。保存できてから表示を変える
  function handleConvertToItem(groupId: number) {
    setReordering(true);
    setReorderError(null);
    enqueueItemSave(list.id, async () => {
      try {
        const result = await clientApi<GroupToItemResult>(
          `/groups/${groupId}/convert-to-item`,
          { method: "POST" },
        );
        // 中の項目は所属と順番だけを変える。チェックは手元のまま（送った後に押したチェックを消さない）
        const moved = new Map(result.items.map((item) => [item.id, item]));
        setGroups((current) => current.filter((group) => group.id !== groupId));
        setItems((current) =>
          [
            // D-295：この見出しの上に置いた未分類の項目は、次のグループの上に残す
            ...withGroupsReleased(allGroups, current, new Set([groupId])).map(
              (item) => {
                const saved = moved.get(item.id);
                return saved
                  ? { ...item, group_id: null, sort_order: saved.sort_order }
                  : item;
              },
            ),
            keepOmittedFields(result.item, undefined),
          ].sort(byListOrder),
        );
        setNotice(`「${result.item.name}」を項目にしました。`);
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        setReorderError(convertErrorMessage(failure));
      } finally {
        setReordering(false);
      }
    });
  }

  // 名前付きグループの中だけ1段下げ、末尾の持ち物は見出しと同じ列にそろえる（利用者の指示）。
  // pl-7 はチェック欄（size-5）と見出しとのすき間（gap-2）を合わせた幅
  function renderItems(
    groupId: number | null,
    sectionItems: PackingListItem[],
  ) {
    const placement =
      inlineAddition && inlineAddition.groupId === groupId
        ? inlineAddition
        : null;
    const afterId =
      placement && (placement.shownAfter ?? savedAnchorId(placement.after));
    const rowsByAnchor = new Map<number, UnsavedItem[]>();
    if (groupId !== null) {
      for (const row of pendingAdds) {
        if (row.insertion?.groupId !== groupId) continue;
        const id = savedAnchorId(row.insertion.anchor.previous);
        const rows = rowsByAnchor.get(id) ?? [];
        rows.push(row);
        rowsByAnchor.set(id, rows);
      }
    }
    const unmatchedRows = [...rowsByAnchor.entries()].flatMap(([id, rows]) =>
      sectionItems.some((item) => item.id === id) ? [] : rows,
    );
    const editor = placement && (
      <li key="inline-add">
        <AddItemRow
          ref={inlineEditor}
          listId={list.id}
          pinned={false}
          purchases={purchases}
          // D-247（利用者が案から選んだ）：グループの中の追加欄でも、2行以上を貼り付けたら「まとめて追加」を開き、
          // このグループに入れる
          onPasteLines={(text) =>
            setPasted({ text, groupId: placement.groupId })
          }
          inline={{
            ...placement,
            onAdvance: (after) => setInlineAddition({ ...placement, after }),
            onClose: (restoreFocus) => {
              if (restoreFocus && afterId !== null) {
                flushSync(() => setInlineAddition(null));
                document.getElementById(itemCheckboxId(afterId))?.focus();
              } else {
                setInlineAddition(null);
              }
            },
          }}
        />
      </li>
    );
    return (
      <SortableContext
        items={sectionItems}
        strategy={verticalListSortingStrategy}
      >
        {/* D-254：チェック済みを表示している間、チェックで上下に移る行を滑らかに動かす。
            ドラッグ中・並べ替えの保存中は、dnd-kit の動きと重ねない */}
        <AnimatedItemList
          animate={
            showChecked &&
            draggingItemId === null &&
            !draggingGroup &&
            !reordering
          }
          className={`flex flex-col ${groupId !== null ? "pl-7" : ""}`}
        >
          {sectionItems.flatMap((item) => [
            <ItemRow
              key={item.id}
              item={item}
              // D-264：繰り返し利用の設定をやめ、一度でもチェックした項目に前回のチェックを出す
              lastChecked={lastChecked(item.last_checked_at, today)}
              unsavedEdit={unsavedChanges.edits.get(item.id)}
              deleteError={unsavedChanges.deleteErrors.get(item.id) ?? null}
              onToggleCheck={handleToggleCheck}
              onEdit={handleEditItem}
              onContinueInGroup={openInlineAddition}
              onDelete={handleDeleteItem}
              onRetryEdit={(target) => retryItemEdit(list.id, target.id)}
              onDiscardEdit={(target) => discardItemEdit(list.id, target.id)}
              onSaveAsFavorite={(target, backToMenu) =>
                openFromRowMenu(() => setSavingItem(target), backToMenu)
              }
              onShowHistory={(target, backToMenu) =>
                openFromRowMenu(() => setHistoryItem(target), backToMenu)
              }
              onConvertToGroup={handleConvertToGroup}
              onHide={(target) =>
                handleSetHidden(
                  { kind: "item", id: target.id, name: target.name },
                  true,
                )
              }
              sortDisabled={reordering}
              section={sectionOf(item)}
              sinks={sinksBelow(item)}
              side={
                showChecked ? (sinksBelow(item) ? "bottom" : "top") : undefined
              }
              {...swipeProps(`item-${item.id}`)}
            />,
            ...(rowsByAnchor.get(item.id) ?? []).map(renderPendingAddition),
            ...(item.id === afterId ? [editor] : []),
          ])}
          {unmatchedRows.map(renderPendingAddition)}
          {placement &&
            !sectionItems.some((item) => item.id === afterId) &&
            editor}
        </AnimatedItemList>
      </SortableContext>
    );
  }

  // D-106：持ち物が入ったグループに、空だったときのチェックを残さない。
  // D-250（利用者が案から選んだ）：項目・グループを隠す・再表示する。押した瞬間に一覧から外して下の「隠した項目・グループ」へ移し
  // （再表示では元の位置に出し）、保存（API-11・44）はチェックと同じ列で裏で送る。保存できたら画面下に知らせ、
  // 失敗したら元に戻して理由を出す。共同編集のメンバーにも同じに隠れる
  function handleSetHidden(
    entry: { kind: "item" | "group"; id: number; name: string },
    hidden: boolean,
  ) {
    const apply = (value: boolean) => {
      if (entry.kind === "item") {
        setItems((current) =>
          current.map((candidate) =>
            candidate.id === entry.id
              ? { ...candidate, is_hidden: value }
              : candidate,
          ),
        );
      } else {
        setGroups((current) =>
          current.map((candidate) =>
            candidate.id === entry.id
              ? { ...candidate, is_hidden: value }
              : candidate,
          ),
        );
      }
    };
    // D-293：手で隠した・再表示したグループは、後の取り消しで前の状態へ戻さない
    if (entry.kind === "group") forgetReopenedGroup(entry.id);
    setGroupCheckError(null);
    if (hidden) {
      // 隠れる行（グループは見出しと中の項目）にカーソルがあれば、下の帯の「隠した項目・グループ」のボタンへ移す（D-238 と同じ、D-252）
      const active = document.activeElement;
      const focusLost = !active || active === document.body;
      const area =
        entry.kind === "item"
          ? document.getElementById(itemCheckboxId(entry.id))?.closest("li")
          : document.getElementById(sectionId(entry.id));
      if (focusLost || (area && active && area.contains(active)))
        pendingFocusId.current = hiddenToggleId;
    } else {
      moveFocusAfterUnhide(
        1,
        entry.kind === "item"
          ? entry.id
          : items.find((item) => item.group_id === entry.id)?.id,
      );
    }
    apply(hidden);
    // D-106：戻した項目が空に見えていたグループに入るので、空のときのチェックの記録を外す（Laravel も外す）
    if (!hidden && entry.kind === "item") {
      clearEmptyGroupCheck(
        allItems.find((item) => item.id === entry.id)?.group_id ?? null,
      );
    }
    enqueueItemSave(list.id, async () => {
      try {
        await clientApi<unknown>(
          entry.kind === "item" ? `/items/${entry.id}` : `/groups/${entry.id}`,
          { method: "PATCH", body: { is_hidden: hidden } },
        );
        setNotice(
          hidden
            ? `「${entry.name}」を隠しました。`
            : `「${entry.name}」を再表示しました。`,
        );
      } catch (failure) {
        apply(!hidden);
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) router.refresh();
        else setGroupCheckError(hiddenErrorMessage(failure));
      }
    });
  }

  // 再表示すると「隠した項目・グループ」の一覧の行が消えるので、まだ残っていればそのボタンへ（一覧は開いたまま）、
  // 全部なくなるなら再表示した項目へカーソルを移す（ボタンと一覧も消える）。count は消える行の数
  function moveFocusAfterUnhide(count: number, itemId: number | undefined) {
    const active = document.activeElement;
    const focusLost = !active || active === document.body;
    if (!focusLost && !active.closest("[data-hidden-entries]")) return;
    pendingFocusId.current =
      hiddenEntries.length > count
        ? hiddenToggleId
        : itemId !== undefined
          ? itemCheckboxId(itemId)
          : null;
  }

  // D-294（利用者が案から選んだ）：隠した一覧の見出しの「すべて再表示」。画面の動きは1件の再表示（handleSetHidden）と同じ。
  // 1件ずつ送ると途中で止まったときに一部だけ残るので、1回の通信で送る（API-98）。送るのは一覧に出ていた項目だけで、
  // ほかのメンバーが後から隠した項目は隠れたままになる
  function handleUnhideGroupItems({ id: groupId, name, items }: HiddenSection) {
    const itemIds = items.map((item) => item.id);
    const apply = (ids: readonly number[], value: boolean) =>
      setItems((current) =>
        current.map((item) =>
          ids.includes(item.id) ? { ...item, is_hidden: value } : item,
        ),
      );
    const wasChecked = allGroups.some(
      (group) => group.id === groupId && group.is_checked,
    );
    setGroupCheckError(null);
    // チェック済みを隠しているときは、一覧に出る未チェックの項目へ移す
    moveFocusAfterUnhide(
      itemIds.length,
      allItems.find(
        (item) =>
          itemIds.includes(item.id) && (showChecked || !item.is_checked),
      )?.id,
    );
    apply(itemIds, false);
    // D-106：空に見えていたグループに項目が入るので、空のときのチェックの記録を外す（Laravel も外す）
    clearEmptyGroupCheck(groupId);
    const version = emptyGroupCheckVersions.current.get(groupId);
    enqueueItemSave(list.id, async () => {
      try {
        const { item_ids: shownIds } = await clientApi<UnhideItemsResult>(
          `/groups/${groupId}/unhide-items`,
          { method: "POST", body: { item_ids: itemIds } },
        );
        // ほかのメンバーが先に消した・移した・グループごと隠した項目は、再表示できていない。読み直して今の状態を出す
        const missingIds = itemIds.filter((id) => !shownIds.includes(id));
        if (missingIds.length > 0) {
          apply(missingIds, true);
          syncNow();
        }
        if (shownIds.length > 0)
          setNotice(`「${name}」の${shownIds.length}件を再表示しました。`);
        else setGroupCheckError(UNHIDE_REFUSED_MESSAGE);
      } catch (failure) {
        apply(itemIds, true);
        // 送っている間に項目が入った（チェックは外れている）ときは戻さない（D-106）
        if (
          wasChecked &&
          emptyGroupCheckVersions.current.get(groupId) === version
        )
          setGroupCheck(groupId, true);
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) router.refresh();
        else setGroupCheckError(hiddenErrorMessage(failure));
      }
    });
  }

  function clearEmptyGroupCheck(groupId: number | null) {
    if (groupId === null) return;
    // D-302：項目が入ったグループの、まだ送っていない空のときのチェックは送らない
    dropUnsentChecks(list.id, "group", [groupId]);
    emptyGroupCheckVersions.current.set(
      groupId,
      (emptyGroupCheckVersions.current.get(groupId) ?? 0) + 1,
    );
    cancelGroupHide(groupId);
    setGroups((current) =>
      current.map((group) =>
        group.id === groupId ? { ...group, is_checked: false } : group,
      ),
    );
  }

  // API-42・V-23（46行Jメモ）・C-01〜08。
  // D-146：押した瞬間に表示を変え（隠すのもすぐ始める）、保存は裏で送る。失敗したら元に戻して画面下に理由を出す
  function handleEmptyGroupCheck(groupId: number) {
    const group = groups.find((existing) => existing.id === groupId);
    if (!group) return;
    const checked = !group.is_checked;
    const version = emptyGroupCheckVersions.current.get(groupId) ?? 0;
    const shown = showChecked;
    const undoing = group.is_checked && isGroupWaitingToHide(groupId);
    if (group.is_checked && !shown && !undoing) return;
    setGroupCheckError(null);
    if (!checked) cancelGroupHide(groupId);
    else if (!shown) hideGroupLater(groupId);
    setGroupCheck(groupId, checked);
    // D-302：通信できないときは、押す前に戻さず、送らずに残す（通信が戻ったら送る）。
    // 送っている間に項目が入ったグループの分は残さない（チェックは外れている、D-106）
    const hold = (attempted: boolean) => {
      if ((emptyGroupCheckVersions.current.get(groupId) ?? 0) !== version)
        return;
      holdUnsentCheck(list.id, {
        kind: "group",
        id: groupId,
        wanted: checked,
        wasChecked: !checked,
        before: null,
        shownCheckedAt: null,
        attempted,
      });
    };
    // まだ送っていないチェックを押し直したら、送る状態だけを替える
    if (unsentCheckOf(list.id, "group", groupId)) {
      hold(false);
      return;
    }
    // D-303：返事を待つ間にアプリを閉じても、次に開いたときに送れるよう、押したときに端末へ覚える
    const pressedAt = rememberPressedChecks(list.id, [
      {
        kind: "group",
        id: groupId,
        wanted: checked,
        wasChecked: !checked,
        shownCheckedAt: null,
      },
    ]);
    enqueueItemSave(list.id, async () => {
      try {
        // 先に残したチェックがあれば、その後ろに並べる（押した順に送る）
        if (hasUnsentChecks(list.id)) {
          hold(false);
          return;
        }
        await clientApi<void>(`/groups/${groupId}/check`, {
          method: "PATCH",
          body: { is_checked: checked },
          timeoutMs: CHECK_SAVE_TIMEOUT_MS,
        });
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        if (isConnectionFailure(failure)) {
          hold(true);
          return;
        }
        // 送っている間に持ち物が入った（チェックは外れている）ときは戻さない（D-106）
        if ((emptyGroupCheckVersions.current.get(groupId) ?? 0) === version) {
          setGroupCheck(groupId, !checked);
          if (checked) cancelGroupHide(groupId);
          // 取り消しに失敗したら、チェック済みのまま隠れるのを待ち直す
          else if (!shown) hideGroupLater(groupId);
        }
        setGroupCheckError(groupCheckErrorMessage(failure));
      } finally {
        forgetPressedChecks(list.id, "group", [groupId], pressedAt);
      }
    });
  }

  function setGroupCheck(groupId: number, checked: boolean) {
    setGroups((current) =>
      current.map((existing) =>
        existing.id === groupId
          ? { ...existing, is_checked: checked }
          : existing,
      ),
    );
  }

  // F-25・D-99：全件チェック後、隠れるまでの1秒間だけ直前の状態へ戻せる（利用者の指示）。
  // API-37、09_バリデーション15・34行Jメモ（V-09・V-19）と38〜45行Jメモ（C-01〜08）を確認。
  // D-146：押した瞬間に表示を変え（隠す・下へ動かすのもすぐ始める）、保存は裏で送る。
  // 保存の途中でも押せるので、1秒の取り消しも通信を待たずにできる
  function handleGroupCheck(groupId: number | null) {
    const groupItems = items.filter((item) => item.group_id === groupId);
    if (groupItems.length === 0) {
      if (groupId !== null) handleEmptyGroupCheck(groupId);
      return;
    }

    const allChecked = groupItems.every((item) => item.is_checked);
    const shown = showChecked;
    const previousIds = groupCheckUndo.current.get(groupId);
    const undoItems = groupItems.filter(
      (item) => previousIds?.has(item.id) && isWaitingToHide(item.id),
    );
    const undoing = !shown && allChecked && undoItems.length > 0;
    // D-99：表示中は全件解除し、隠れるまでは今回の分だけ取り消せる。
    if (allChecked && !shown && !undoing) return;

    const targets = undoing ? undoItems : groupItems;
    const targetIds = new Set(targets.map((item) => item.id));
    const checked = !allChecked;
    const changedItems = targets.filter((item) => item.is_checked !== checked);
    setGroupCheckError(null);
    if (undoing) {
      groupCheckUndo.current.delete(groupId);
      for (const item of targets) cancelHide(item.id);
    } else if (checked && !shown) {
      groupCheckUndo.current.set(
        groupId,
        new Set(changedItems.map((item) => item.id)),
      );
      for (const item of changedItems) hideLater(item.id);
    } else {
      groupCheckUndo.current.delete(groupId);
      // 1件ずつ付けて隠れるのを待っている持ち物も、外したらすぐ戻す
      if (!checked) for (const item of changedItems) cancelHide(item.id);
    }
    // D-254：チェック済みを表示している間にまとめて付けた項目も、1秒たってから下へ動かす。外したらすぐ戻す
    for (const item of changedItems) {
      if (checked && shown) sinkLater(item.id);
      else cancelSink(item.id);
    }
    for (const id of targetIds) recentUnchecks.current.delete(id);
    const shownCheckedAt = new Date().toISOString();
    setItems((current) =>
      current.map((item) => {
        if (!targetIds.has(item.id)) return item;
        // D-302：まだ送っていないチェックを元の状態へ戻すときは、前回のチェックも押す前のまま出す
        const unsent = unsentCheckOf(list.id, "item", item.id);
        return unsent?.before && unsent.wasChecked === checked
          ? restoreCheck(item, unsent.before)
          : checkedLocally(item, checked, shownCheckedAt);
      }),
    );
    const pressed = changedItems.map((item) => ({
      kind: "item" as const,
      id: item.id,
      wanted: checked,
      wasChecked: item.is_checked,
      before: item,
      shownCheckedAt: checked ? shownCheckedAt : item.last_checked_at,
    }));
    // D-303：返事を待つ間にアプリを閉じても、次に開いたときに送れるよう、押したときに端末へ覚える
    const pressedAt = rememberPressedChecks(list.id, pressed);
    // D-302：通信できないときは、押す前に戻さず、変えた項目を1件ずつ送らずに残す（通信が戻ったら、押した順に送る）
    const hold = (attempted: boolean) => {
      for (const check of pressed) {
        holdUnsentCheck(list.id, { ...check, attempted });
      }
    };

    enqueueItemSave(list.id, async () => {
      // 先に残したチェックがあれば、その後ろに並べる（押した順に送る）
      if (hasUnsentChecks(list.id)) {
        hold(false);
        return;
      }
      setGroupChecking(groupId);
      try {
        // D-122：変えた後の持ち物（チェックと前回の日付）が返る
        const saved = await clientApi<PackingListItem[]>(
          `/lists/${list.id}/items/checks`,
          {
            method: "PATCH",
            body: { item_ids: [...targetIds], is_checked: checked },
            timeoutMs: CHECK_SAVE_TIMEOUT_MS,
          },
        );
        if (checked) {
          for (const item of changedItems) {
            rememberSavedCheck(
              item.id,
              shownCheckedAt,
              saved.find(({ id }) => id === item.id)?.last_checked_at ?? null,
            );
          }
        }
        mergeSavedCheckDetails(saved);
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        if (isNotFound(failure)) {
          router.refresh();
          return;
        }
        if (isConnectionFailure(failure)) {
          hold(true);
          return;
        }
        // 通信のほかの理由で失敗したら、押す前の状態に戻す（自動では送り直さない）
        if (checked) {
          for (const item of changedItems) {
            rememberFailedCheck(item.id, shownCheckedAt);
          }
        }
        const before = new Map(changedItems.map((item) => [item.id, item]));
        setItems((current) =>
          current.map((item) => {
            const previous = before.get(item.id);
            return previous ? restoreCheck(item, previous) : item;
          }),
        );
        if (undoing) {
          // 取り消しに失敗したら、チェック済みのまま隠れるのを待ち直す
          for (const item of targets) hideLater(item.id);
        } else {
          groupCheckUndo.current.delete(groupId);
          for (const item of changedItems) {
            if (item.is_checked) continue;
            cancelHide(item.id);
            cancelSink(item.id);
          }
        }
        setGroupCheckError(groupCheckErrorMessage(failure));
      } finally {
        setGroupChecking(undefined);
        forgetPressedChecks(
          list.id,
          "item",
          changedItems.map((item) => item.id),
          pressedAt,
        );
      }
    });
  }

  // D-146（利用者の指示）：チェックの保存は、押した順に1つずつ裏で送る（同じ持ち物を続けて変えても、最後の操作が残る）。
  // D-150：名前・メモの編集、1件の削除と同じ順番に並べる（itemSaveQueue）

  // まだ送っていない1件のチェック。送る前に押し直したら、送る値だけを変える。
  // undoReuse は「元に戻す」で付けたチェック（D-272）。手で押し直したら、ふつうのチェックとして送る
  const pendingItemChecks = useRef(
    new Map<
      number,
      {
        wanted: boolean;
        before: PackingListItem;
        // 保存の間に画面へ出している前回のチェックの日時（付けたばかりなら端末の時刻）。保存できた日時との組を覚える（D-280）
        shownCheckedAt: string | null;
        // D-303：押した時刻。端末に覚えた分を、返事が来たら消すのに使う（「元に戻す」で付けたチェックは覚えない）
        pressedAt?: number;
        undoReuse?: boolean;
        // D-285：「元に戻す」で、隠した状態へも戻す（再表示して戻した、チェック済みだった項目）
        undoHidden?: boolean;
        // D-293：そのとき再表示したグループの、前の状態
        reopened?: ReopenedGroup;
        // D-302：先に送った同じ項目のチェックに返事がなかった（Laravel に届いたか分からない）。
        // 元の状態へ押し直していても、最後の状態を送る
        resend?: boolean;
      }
    >(),
  );
  // D-245：1件ずつ外した時刻（項目の ID → 時刻）。1分以内の付け直しで、前回のチェックを変えずに出すために覚える。
  // まとめて付ける・外す（見出しのチェック・チェックを全部外す）と消す（その後のチェックは新しく記録される）
  const recentUnchecks = useRef(new Map<number, number>());

  // SC-07-7・F-06・D-146（利用者の指示）：チェックを押した瞬間に表示を変え、隠す・下へ動かすのもすぐ始める（D-94・D-122）。
  // 保存（API-11）は裏で送り、失敗したら押す前の状態に戻して画面下に理由を出す。
  // 行は1秒で隠れることがあるので、保存と失敗の扱いは行ではなくここで持つ
  function handleToggleCheck(item: PackingListItem) {
    const checked = !item.is_checked;
    setGroupCheckError(null);
    const pending = pendingItemChecks.current.get(item.id);
    // D-302：まだ送っていないチェックを押し直したら、送る状態だけを替える。
    // 元の状態へ戻したときは、前回のチェックも押す前のまま出す（送っていないチェックの日時を残さない）
    const unsent = pending
      ? undefined
      : unsentCheckOf(list.id, "item", item.id);
    if (unsent?.before) {
      recentUnchecks.current.delete(item.id);
      const before = restoreCheck(item, unsent.before);
      const restored =
        unsent.wasChecked === checked
          ? before
          : checkedLocally(before, checked);
      handleChanged(restored);
      holdUnsentCheck(list.id, {
        ...unsent,
        wanted: checked,
        shownCheckedAt: restored.last_checked_at,
        attempted: false,
      });
      return;
    }
    const shown = toggledLocally(item, recentUnchecks.current);
    handleChanged(shown);
    // D-303：返事を待つ間にアプリを閉じても、次に開いたときに送れるよう、押したときに端末へ覚える
    const pressedAt = rememberPressedChecks(list.id, [
      {
        kind: "item",
        id: item.id,
        wanted: checked,
        wasChecked: item.is_checked,
        shownCheckedAt: shown.last_checked_at,
      },
    ]);
    if (pending) {
      // D-272：まだ送っていない「元に戻す」を外したら、戻したままになる。次のチェックは新しい購入として出す
      if (pending.undoReuse) recentUnchecks.current.delete(item.id);
      pending.wanted = checked;
      pending.shownCheckedAt = shown.last_checked_at;
      pending.pressedAt = pressedAt;
      pending.undoReuse = false;
      pending.undoHidden = false;
      return;
    }
    pendingItemChecks.current.set(item.id, {
      wanted: checked,
      before: item,
      shownCheckedAt: shown.last_checked_at,
      pressedAt,
    });
    enqueueItemSave(list.id, () => saveItemCheck(item.id));
  }

  async function saveItemCheck(itemId: number) {
    const pressedAt = pendingItemChecks.current.get(itemId)?.pressedAt;
    try {
      await sendItemCheck(itemId);
    } finally {
      if (pressedAt !== undefined) {
        forgetPressedChecks(list.id, "item", [itemId], pressedAt);
      }
    }
  }

  async function sendItemCheck(itemId: number) {
    const pending = pendingItemChecks.current.get(itemId);
    pendingItemChecks.current.delete(itemId);
    // 送る前に押し直して元に戻っていれば、送らない
    if (
      !pending ||
      (pending.wanted === pending.before.is_checked && !pending.resend)
    )
      return;
    // D-302：先に残したチェックがあれば、その後ろに並べる（押した順に送る。通信できない間に、1件ずつ返事を待たない）。
    // 「元に戻す」（D-271）は今までどおり送る
    if (!pending.undoReuse && hasUnsentChecks(list.id)) {
      holdItemCheck(itemId, pending, pending.resend === true);
      return;
    }
    try {
      const undoing = pending.undoReuse
        ? { was_checked: true, was_hidden: pending.undoHidden === true }
        : null;
      const saved = await clientApi<UndoReuseResult>(`/items/${itemId}`, {
        method: "PATCH",
        body: undoing
          ? undoReuseBody(undoing, pending.reopened)
          : { is_checked: pending.wanted },
        timeoutMs: undoing ? undefined : CHECK_SAVE_TIMEOUT_MS,
      });
      // D-272：「元に戻す」より先にほかのメンバーが変えていたら、Laravel はチェックを付けない（新しい購入にもしない）。
      // その後にまた押していなければ、行を外れたままに戻して知らせる。
      // D-285：隠した状態へも戻すはずだった項目は、隠れた・チェック済みの両方になっていなければ断られている。
      // 画面で先に隠した行を、今の状態に直す
      if (
        undoing &&
        !isReuseUndone(saved, undoing) &&
        !pendingItemChecks.current.has(itemId)
      ) {
        cancelHide(itemId);
        cancelSink(itemId);
        recentUnchecks.current.delete(itemId);
        setItems((current) =>
          current.map((item) =>
            item.id === itemId ? keepOmittedFields(saved, item) : item,
          ),
        );
        setGroupCheckError(UNDO_REUSE_REFUSED_MESSAGE);
        return;
      }
      if (saved.is_checked) {
        rememberSavedCheck(
          itemId,
          pending.shownCheckedAt,
          saved.last_checked_at,
        );
      }
      mergeSavedCheckDetails([saved]);
      applyGroupHiddenAgain(saved, pending.reopened);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (isNotFound(failure)) {
        router.refresh();
        return;
      }
      // D-302（利用者が案から選んだ）：通信できないときは、押す前に戻さず、送らずに残す（通信が戻ったら送る）。
      // その後にまた押していれば、その操作に引き継ぐ：押す前の状態は今回のものを使い、返事のなかった今回の分が
      // Laravel に届いていても食い違わないよう、元の状態へ戻していても送る
      if (!pending.undoReuse && isConnectionFailure(failure)) {
        const newer = pendingItemChecks.current.get(itemId);
        if (!newer) holdItemCheck(itemId, pending, true);
        else if (!newer.undoReuse) {
          newer.before = pending.before;
          newer.resend = true;
        }
        return;
      }
      // 新しく付けたチェック（端末の時刻を出していた）が保存できなかったことを覚える（D-280）。
      // 記録を変えずに付け直したチェック（前回の日時のまま）は、Laravel にある日時なので覚えない
      if (
        pending.wanted &&
        pending.shownCheckedAt !== pending.before.last_checked_at
      ) {
        rememberFailedCheck(itemId, pending.shownCheckedAt);
      }
      // その後にまた押していれば、その操作の保存に任せる
      if (!pendingItemChecks.current.has(itemId)) {
        const previous = pending.before;
        groupCheckUndo.current.delete(previous.group_id);
        if (!previous.is_checked) {
          cancelHide(itemId);
          cancelSink(itemId);
        } else if (isCheckedHidden(previous)) {
          hideLater(itemId);
        } else {
          sinkLater(itemId);
        }
        setItems((current) =>
          current.map((item) =>
            item.id === itemId
              ? {
                  ...restoreCheck(item, previous),
                  // D-285：「元に戻す」で先に隠していた行は、出し直す
                  is_hidden: pending.undoHidden
                    ? previous.is_hidden
                    : item.is_hidden,
                }
              : item,
          ),
        );
      }
      setGroupCheckError(itemErrorMessage(failure));
    }
  }

  // D-302：1件のチェックを、送らずに残す。元の状態へ押し直していたら、前回のチェックも押す前に戻す
  function holdItemCheck(
    itemId: number,
    pending: {
      wanted: boolean;
      before: PackingListItem;
      shownCheckedAt: string | null;
    },
    attempted: boolean,
  ) {
    const { wanted, wasChecked, before } = holdUnsentCheck(list.id, {
      kind: "item",
      id: itemId,
      wanted: pending.wanted,
      wasChecked: pending.before.is_checked,
      before: pending.before,
      shownCheckedAt: pending.shownCheckedAt,
      attempted,
    });
    if (wanted !== wasChecked || !before) return;
    setItems((current) =>
      current.map((item) =>
        item.id === itemId && item.is_checked === wanted
          ? restoreCheck(item, before)
          : item,
      ),
    );
  }

  // D-303：閉じる前に送れなかったチェックを、サーバーが描いた内容に重ねる
  function handleUnsentRestored() {
    reconcileUnsentChecks(list.id, list);
    const shown = withUnsentChecks(list.id, {
      items: allItems,
      groups: allGroups,
    });
    setItems(shown.items);
    setGroups(shown.groups);
  }

  // D-302：残したチェックを送れた。保存できた記録を取り込む（空のグループのチェックには記録がない）。
  // 送る前に、ほかの操作の応答で画面のチェックが替わっていたら（履歴の削除など）、Laravel に届いた状態に合わせる
  function handleUnsentSent(saved: PackingListItem | null) {
    if (!saved) return;
    const shown = allItems.find((item) => item.id === saved.id);
    if (
      shown &&
      shown.is_checked !== saved.is_checked &&
      !pendingItemChecks.current.has(saved.id) &&
      !unsentCheckOf(list.id, "item", saved.id)
    ) {
      applyHistoryChange(saved);
      return;
    }
    mergeSavedCheckDetails([saved]);
  }

  // D-302：残したチェックが、通信のほかの理由で保存できなかった。今までの失敗と同じく、押す前に戻して理由を出す
  function handleUnsentRefused(check: UnsentCheck, failure: unknown) {
    if (redirectIfAuthError(failure)) return;
    if (isNotFound(failure)) {
      // ほかのメンバーが消した項目・グループのチェックは送らない。行がまだ出ていれば、読み直して今の内容にする
      const shown =
        check.kind === "item"
          ? allItems.some((item) => item.id === check.id)
          : allGroups.some((group) => group.id === check.id);
      if (shown) router.refresh();
      return;
    }
    if (check.kind === "group") {
      setGroupCheck(check.id, check.wasChecked);
      if (!check.wasChecked) cancelGroupHide(check.id);
      else if (!showChecked) hideGroupLater(check.id);
      setGroupCheckError(groupCheckErrorMessage(failure));
      return;
    }
    const previous = check.before;
    if (!previous) {
      // D-303：前に開いたときのチェックで、押す前の内容が分からない。読み直して今の内容にする
      router.refresh();
    } else {
      groupCheckUndo.current.delete(previous.group_id);
      if (!previous.is_checked) {
        cancelHide(check.id);
        cancelSink(check.id);
      } else if (isCheckedHidden(previous)) {
        hideLater(check.id);
      } else {
        sinkLater(check.id);
      }
      setItems((current) =>
        current.map((item) =>
          item.id === check.id ? restoreCheck(item, previous) : item,
        ),
      );
    }
    setGroupCheckError(itemErrorMessage(failure));
  }

  // 保存できた前回の日付・チェックした人・普段の購入間隔（D-122・D-130・D-278）を取り込む。チェックは、その後にまた押したかもしれないので画面のまま
  function mergeSavedCheckDetails(saved: PackingListItem[]) {
    const savedById = new Map(saved.map((item) => [item.id, item]));
    setItems((current) =>
      current.map((item) => {
        const latest = savedById.get(item.id);
        if (!latest || latest.is_checked !== item.is_checked) return item;
        const { checked_by, purchase_interval_days } = keepOmittedFields(
          latest,
          item,
        );
        return {
          ...item,
          last_checked_at: latest.last_checked_at,
          previous_checked_at: latest.previous_checked_at,
          checked_by,
          purchase_interval_days,
        };
      }),
    );
  }

  // SC-07-18・21：選ぶ表示を始める・やめる。やめたら選んだものを消す
  function setSelectingMode(
    on: boolean,
    purpose: "delete" | "transfer" = "delete",
  ) {
    setSelecting(on);
    setSelectPurpose(purpose);
    setSelectedItemIds(new Set());
    setSelectedGroupIds(new Set());
    if (checkedShownForSelect) setShowChecked(false);
    setCheckedShownForSelect(false);
    setBulkDeleteError(null);
    // D-105：「選んで削除」の間は左スワイプを使わない。戻ったときに「削除」を開いたまま残さない
    setSwipeOpenKey(null);
  }

  // D-265（利用者が決めた）：「チェック済みを削除」の代わりに、選ぶ表示でチェック済みの項目をまとめて選ぶ。
  // 隠しているチェック済みも一覧に出し、消すもの・移すものを見て、残したい項目は押して外せるようにする。
  // 隠した項目（D-250）は items に入っていないので選ばない
  function selectCheckedItems() {
    if (!showChecked) {
      setShowChecked(true);
      setCheckedShownForSelect(true);
    }
    setSelectedItemIds((current) => {
      const next = new Set(current);
      for (const item of checkedItems) next.add(item.id);
      return next;
    });
  }

  function toggleInSet(
    set: ReadonlySet<number>,
    id: number,
  ): ReadonlySet<number> {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }

  // 削除・コピー・移動する持ち物：1件ずつ選んだものと、選んだグループの中の全有効持ち物（隠れたチェック済みも含む）
  const targetItemIds = items
    .filter(
      (item) =>
        selectedItemIds.has(item.id) ||
        (item.group_id !== null && selectedGroupIds.has(item.group_id)),
    )
    .map((item) => item.id);

  // D-100：選んだグループの中の項目も含め、実際に削除する対象を伝える。
  // D-259：選んだグループの中の隠した項目は送らないので、残ることを添える
  function bulkDeleteConfirmation() {
    const itemCount = targetItemIds.length;
    const groupCount = selectedGroupIds.size;
    const notes = unsentGroupItemsNotes(
      unsentGroupItems(allItems, targetItemIds, selectedGroupIds),
    );
    const withNotes = (message: ReactNode) =>
      notes.length === 0 ? message : [message, ...notes];
    if (itemCount === 0) {
      return {
        title: "選んだグループの削除",
        message: withNotes(`選んだグループ（${groupCount}件）を削除しますか？`),
      };
    }
    if (groupCount === 0) {
      return {
        title: "選んだ項目の削除",
        message: `選んだ項目（${itemCount}件）を削除しますか？`,
      };
    }
    return {
      title: "選んだ項目・グループの削除",
      message: withNotes(
        <>
          選んだ<span className="whitespace-nowrap">項目（{itemCount}件）</span>
          と
          <span className="whitespace-nowrap">グループ（{groupCount}件）</span>
          を削除しますか？
        </>,
      ),
    };
  }

  // 削除の入口が違っても、API-38の結果と公開状態を同じように反映する。復元候補は増やさない（D-100）。
  function handleBulkDeleted(
    itemIds: number[],
    groupIds: number[],
    result: ItemDeleteResult,
  ) {
    const removedItems = new Set(itemIds);
    const removedGroups = new Set(groupIds);
    // D-150：消した持ち物の、まだ送っていない名前・メモの編集は送らない
    for (const itemId of itemIds) discardItemEdit(list.id, itemId);
    // D-250：消したグループに残った項目（送っていない隠した項目）は、Laravel と同じく未分類へ移す
    // D-295：消したグループの上に置いた未分類の項目は、次のグループの上に残す
    setItems((current) =>
      withGroupsReleased(allGroups, current, removedGroups).flatMap((item) => {
        if (removedItems.has(item.id)) return [];
        if (item.group_id === null || !removedGroups.has(item.group_id))
          return [item];
        return [{ ...item, group_id: null }];
      }),
    );
    setGroups((current) =>
      current.filter((group) => !removedGroups.has(group.id)),
    );
    // D-136：公開内容は写しなので、持ち物を消しても公開は変わらない（D-51をやめた）
    setIsPublic(result.is_public);
  }

  // F-26・D-100：持ち物とグループをまとめて削除する（API-38）。確認してから消すので、戻す候補には入れない。
  // 「選んで削除」と、見出しの左スワイプ（D-105）の両方で使う。消せたら true
  async function deleteItemsAndGroups(
    itemIds: number[],
    groupIds: number[],
  ): Promise<boolean> {
    setBulkDeleting(true);
    setBulkDeleteError(null);
    try {
      const result = await clientApi<ItemDeleteResult>(
        `/lists/${list.id}/items/bulk-delete`,
        { method: "POST", body: { item_ids: itemIds, group_ids: groupIds } },
      );
      handleBulkDeleted(itemIds, groupIds, result);
      return true;
    } catch (failure) {
      if (redirectIfAuthError(failure)) return false;
      if (isNotFound(failure)) {
        router.refresh();
        return false;
      }
      // 失敗したときは選んだものを残し、確認の中に理由を出す
      setBulkDeleteError(bulkDeleteErrorMessage(failure));
      return false;
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleBulkDelete() {
    if (await deleteItemsAndGroups(targetItemIds, [...selectedGroupIds])) {
      setConfirmingDelete(false);
      setSelectingMode(false);
    }
  }

  // F-32・D-118：コピー・移動できたら選ぶ表示をやめ、今の画面に残って結果と「開く」を出す。
  // 移動は同じ持ち物が移し先へ移るので、この画面から外す
  function handleTransferred(
    mode: OwnTransferMode,
    itemIds: number[],
    result: ItemTransferResult,
  ) {
    setTransfer(null);
    setSelectingMode(false);
    const href = `/lists/${result.list.id}`;
    if (mode === "copy") {
      setNotice({
        text: `${result.count}件を「${result.list.title}」にコピーしました。`,
        href,
      });
      return;
    }
    const moved = new Set(itemIds);
    setItems((current) => current.filter((item) => !moved.has(item.id)));
    // D-136：公開内容は写しなので、全部移しても公開は変わらない（D-51をやめた）
    setIsPublic(result.is_public);
    setNotice({
      text: `${result.count}件を「${result.list.title}」に移動しました。`,
      href,
    });
  }

  // D-105（利用者の指示）：見出しの左スワイプで消すグループは、中の全有効持ち物（隠れたチェック済みも含む）ごと消す。
  // 「選んで削除」でグループを選んだときと同じで、元に戻せない（D-100）
  // D-257：「隠した項目・グループ」の一覧から消す隠したグループは、中の項目が全部隠れているので、全部（allItems）を消す
  const swipeDeleteItemIds = swipeDeleteGroup
    ? (swipeDeleteGroup.hidden ? allItems : items)
        .filter((item) => item.group_id === swipeDeleteGroup.id)
        .map((item) => item.id)
    : [];

  function swipeDeleteMessage(): string | string[] {
    if (!swipeDeleteGroup) return "";
    // D-259：中の隠した項目は送らないので、残ることを添える
    return [
      ...groupDeleteMessage(swipeDeleteGroup.name, swipeDeleteItemIds.length),
      ...unsentGroupItemsNotes(
        unsentGroupItems(
          allItems,
          swipeDeleteItemIds,
          new Set([swipeDeleteGroup.id]),
        ),
      ),
    ];
  }

  async function handleSwipeGroupDelete() {
    if (!swipeDeleteGroup) return;
    // D-257：「隠した項目・グループ」の一覧から消すときは、消した行の代わりのカーソルの移し先を先に決める（キーボードのときだけ、D-189）
    // D-275：見出しの「…」から消すときは、押した「…」が見出しごと消えるので、下の帯の「選んで追加」へ移す（同じくキーボードのときだけ）
    const focusAfter = swipeDeleteGroup.hidden
      ? hiddenRemovalFocusId()
      : swipeDeleteGroup.reopenMenu && !pointerInput.current
        ? savedItemsButtonId
        : null;
    if (await deleteItemsAndGroups(swipeDeleteItemIds, [swipeDeleteGroup.id])) {
      setSwipeDeleteGroup(null);
      if (focusAfter) pendingFocusId.current = focusAfter;
    }
  }

  // D-257：「隠した項目・グループ」の一覧の行を消した後のカーソルの移し先。キーボードで操作していたときだけ移す（D-189）。
  // 「再表示」と同じく、残りがあれば「隠した項目・グループ」のボタンへ。最後の1件ならボタンも一覧も消えるので、隣の「よく使う項目」へ
  function hiddenRemovalFocusId(): string | null {
    if (pointerInput.current) return null;
    return hiddenEntries.length > 1 ? hiddenToggleId : savedItemsButtonId;
  }

  // D-257（利用者が案から選んだ）：「隠した項目・グループ」の一覧から、再表示せずに削除する。項目は「…」・左スワイプの削除と同じく、
  // 確認せずに消して「元に戻す」を出す（D-140・D-255）。グループは見出しの左スワイプと同じ確認を出し、中の項目ごと消す（D-105）。
  // 確認を出している間は一覧を開いたままにし、「キャンセル」で一覧（「…」から選んだときはその「…」）に戻る
  function handleDeleteHiddenEntry(
    entry: HiddenEntry,
    reopenMenu?: () => void,
  ) {
    if (entry.kind === "group") {
      setBulkDeleteError(null);
      setSwipeDeleteGroup({
        id: entry.id,
        name: entry.name,
        hidden: true,
        reopenMenu,
      });
      return;
    }
    const item = allItems.find((candidate) => candidate.id === entry.id);
    if (!item) return;
    const focusAfter = hiddenRemovalFocusId();
    if (focusAfter) pendingFocusId.current = focusAfter;
    handleDeleteItem(item, true);
  }

  // D-254：区切りに出す項目。チェック済みを表示している間は、未チェックを上・チェック済みを下に並べて出す
  function shownItemsIn(section: string): PackingListItem[] {
    return arrangeChecked(
      sortableItems.filter((item) => sectionOf(item) === section),
    );
  }

  // D-295：グループのすぐ上に置いた未分類の項目。項目がなくても、動かした項目を置ける区切りにする
  function renderUngroupedAbove(groupId: number) {
    const sectionItems = shownItemsIn(ungroupedSectionId(groupId));
    return (
      <UngroupedAboveSection
        groupId={groupId}
        empty={sectionItems.length === 0}
        draggingGroup={draggingGroup}
      >
        {renderItems(null, sectionItems)}
      </UngroupedAboveSection>
    );
  }

  // 見出しを動かすときに並ぶ区切り：グループと、その上に見えている未分類の項目のまとまり（D-295）
  const sortBlocks = visibleGroups.flatMap((group): SortBlock[] => [
    ...(shownItemsIn(ungroupedSectionId(group.id)).length > 0
      ? [{ above: true, groupId: group.id }]
      : []),
    { above: false, groupId: group.id },
  ]);

  function renderSection(groupId: number | null, title: string) {
    const sectionItems = shownItemsIn(sectionId(groupId));
    // D-110：たたんだグループの持ち物は出さない。ドラッグで入れようとしている持ち物だけは、
    // 入る位置（グループの最後）が分かるよう見出しの下に出す。件数はたたむ前と同じ数を出す
    const collapsed =
      groupId !== null && collapsedGroups.collapsed.has(groupId);
    const shownItems = collapsed
      ? sectionItems.filter((item) => item.id === draggingItemId)
      : sectionItems;
    const groupItems = items.filter((item) => item.group_id === groupId);
    const total = groupItems.length;
    // 隠れたチェック済みも含め、全件チェック済みのときだけ印を付ける（利用者の指示、D-99を変更）。
    const allChecked =
      total > 0
        ? groupItems.every((item) => item.is_checked)
        : groups.some((group) => group.id === groupId && group.is_checked);

    return (
      // SC-07-6：件数は画面に出している持ち物だけを数え、チェック済みを隠しているときは含めない
      // （D-95、利用者の指示）。空のグループは「0件」
      <GroupSection
        key={sectionId(groupId)}
        groupId={groupId}
        title={title}
        count={sectionItems.length}
        sortDisabled={reordering}
        allChecked={allChecked}
        // 全件チェック済みでも持ち物と同じ色を保ち、猶予中は取り消せる（利用者の指示）。
        checkDisabled={reordering}
        onToggleCheck={() => handleGroupCheck(groupId)}
        // D-105：名前付きグループの見出しだけ。未分類には見出しがないので使わない
        {...swipeProps(`group-${groupId}`)}
        swipeDisabled={bulkDeleting || groupChecking !== undefined}
        // D-275：「…」の「削除」から開いたときは、確認の「キャンセル」でその「…」を開き直す（D-189）
        onDelete={(reopenMenu) => {
          if (groupId === null) return;
          setBulkDeleteError(null);
          setSwipeDeleteGroup({ id: groupId, name: title, reopenMenu });
        }}
        // D-109：名前を変えたら、保存できた名前で見出しを書き換える。同名の確認には隠したグループも含める
        otherGroupNames={allGroups
          .filter((group) => group.id !== groupId)
          .map((group) => group.name)}
        onRenamed={(saved) =>
          setGroups((current) =>
            current.map((group) =>
              group.id === saved.id ? { ...group, name: saved.name } : group,
            ),
          )
        }
        // D-166：同じボタンのメニューの「項目にする」。未分類には見出しがないので使わない
        onConvertToItem={() => {
          if (groupId !== null) handleConvertToItem(groupId);
        }}
        // D-172：同じメニューの「グループを保存」。未分類には見出しがないので使わない
        onSaveAsFavorite={(backToMenu) => {
          if (groupId !== null)
            openFromRowMenu(() => setSavingGroupId(groupId), backToMenu);
        }}
        // D-250：同じメニュー・左スワイプの「隠す」。見出しも中の項目もまとめて下の帯の「隠した項目・グループ」へ移す
        onHide={() => {
          if (groupId !== null)
            handleSetHidden({ kind: "group", id: groupId, name: title }, true);
        }}
        collapsed={collapsed}
        onToggleCollapsed={() => {
          if (groupId !== null) collapsedGroups.toggle(groupId);
        }}
        // D-124：まとめ表示ではリスト名が h2 なので、グループは1段下げる
        headingLevel={combined ? 3 : 2}
      >
        {(!collapsed || shownItems.length > 0) &&
          renderItems(groupId, shownItems)}
        {groupId === null && (
          // 利用者の指示で、空の未分類にも追加の行を残す。未保存の行は件数に含めない。
          // D-134：追加欄はふだん閉じ、一覧の下の空きを押すと開く。
          // D-142（利用者の指示）：見える持ち物がないとき（0件・すべてチェック済みで隠している）は出したままにする。
          // グループをたたんで見えないだけのときは含めない（visibleItems はたたんだグループの中も数える）
          <AddItemRow
            ref={addItemRow}
            listId={list.id}
            pendingRows={pendingAdds.filter((row) => !row.insertion)}
            pinned={visibleItems.length === 0}
            purchases={purchases}
            onPasteLines={(text) => setPasted({ text, groupId: null })}
            // D-134：SC-07 では画面の下の帯に置くので、まとめ表示のときだけ一覧の下に置く。
            // D-252：「隠した項目・グループ」は「よく使う項目」の左。分割表示では「よく使う項目」だけ画面の下の帯へ移す（D-233）
            trailing={
              combined ? (
                <div className="flex items-center gap-3">
                  {hiddenButton}
                  <span className="contents split:hidden">
                    {savedItemsButton}
                  </span>
                </div>
              ) : undefined
            }
            trailingInSplit={hiddenEntries.length > 0}
          />
        )}
      </GroupSection>
    );
  }

  // D-250：「隠した項目・グループ」の一覧に出す行。リストの並び（グループの順、その中は項目の順、未分類は置いた場所）にそろえる。
  // 隠したグループの中の項目は、グループの行にまとめる（1件ずつは出さない）
  const hiddenEntries = listSections(allGroups, allItems).flatMap(
    ({ group, items: sectionItems }): HiddenEntry[] =>
      group?.is_hidden
        ? [
            {
              kind: "group",
              id: group.id,
              name: group.name,
              // D-253：押して開いたときに中の項目を出す（一覧と同じ順）
              items: [...sectionItems]
                .sort((a, b) => a.sort_order - b.sort_order)
                .map((item) => ({
                  id: item.id,
                  name: item.name,
                  isChecked: item.is_checked,
                })),
            },
          ]
        : sectionItems
            .filter((item) => item.is_hidden)
            .map((item) => ({
              kind: "item",
              id: item.id,
              name: item.name,
              group: group && { id: group.id, name: group.name },
            })),
  );
  // 最後の1件を戻した後・ほかのメンバーが戻した後に、次に隠したとき一覧が開いて出ないよう閉じておく
  if (hiddenOpen && hiddenEntries.length === 0) setHiddenOpen(false);

  // D-252（利用者が案から選んだ）：隠した項目・グループ（D-250）は、一覧の下ではなく、下の帯の「選んで追加」の左の
  // 小さなボタンにまとめる（一覧の中で目立たせないため）。SC-07 は画面の下の帯、まとめ表示（SC-20）は各リストの下。
  // SC-07 では、一覧は画面の下に固定した入れ物（通知を含む）の上に、左右の余白 20px の内側で開く（再表示の知らせに重ねない）。
  // まとめ表示では、各リストの下の行（AddItemRow）の幅に合わせて開く（通知は画面に1つの欄に出る）
  const hiddenButton = hiddenEntries.length > 0 && (
    <HiddenEntriesButton
      entries={hiddenEntries}
      open={hiddenOpen}
      onOpenChange={setHiddenOpen}
      toggleId={hiddenToggleId}
      onRestore={(entry) => handleSetHidden(entry, false)}
      onRestoreAll={handleUnhideGroupItems}
      onDelete={handleDeleteHiddenEntry}
      holdOpen={swipeDeleteGroup?.hidden === true}
      panelClassName={
        combined
          ? "right-0 w-[min(20rem,100%)]"
          : "right-5 w-[min(20rem,calc(100%-2.5rem))]"
      }
    />
  );

  const unmatchedAdds = pendingAdds.filter(
    (row) =>
      row.insertion &&
      !groups.some((group) => group.id === row.insertion?.groupId),
  );
  const footerVisible =
    selecting ||
    notice ||
    reorderError ||
    groupCheckError ||
    restoreError ||
    unsentCheckCount > 0;

  // SC-07-5・D-134：「選んで追加」（形は savedItemsButton.tsx）。SC-07 では画面の下の帯の右端、
  // まとめ表示（SC-20）では各リストの下の右端に置く。空のリスト・全部チェック済みでも使える。
  // D-233：まとめ表示の分割表示では各リストの下に出さず（AddItemRow の split:hidden）、画面の下の帯（CombinedViewDetail）に1つだけ置く
  const savedItemsButton = (
    <button
      type="button"
      // D-257：「隠した項目・グループ」の一覧の最後の1件を消した後に、キーボードのカーソルをここへ移す
      id={savedItemsButtonId}
      onClick={() => openPanel()}
      className={SAVED_ITEMS_BUTTON_CLASS}
    >
      <SavedItemsButtonLabel />
    </button>
  );
  // D-134：「選んで削除」などの選ぶ表示の間（SC-07-18）と、スマホで入力している間は出さない
  const savedBarVisible = !combined && !selecting && !typingOnTouch;
  // D-156（利用者の指示）：下へスクロールしている間（画面の半分より下）だけ、帯の左端に「先頭へ」を出す
  const scrolledDown = useScrolledDown();

  // D-124：まとめ表示（SC-20）のリストの見出し。リスト名を押すと SC-07 を開き、「←」でまとめ表示へ戻る。
  // スマホでは、そのリストを見ている間は画面の上に残し、どのリストの持ち物かが分かるようにする。
  // 個人用のリストには印を付けない（SC-05・SC-07 と同じ）。
  // D-125：分割表示では、上下それぞれの上に固定する。たたむと見出しだけになり、もう一方が残りの高さを使う。
  // D-135・D-153：文字の大きさに合わせる。小は高さ48px・文字16px、中（初め）は48px・18px、大は64px・24px
  // D-139（利用者の指示）：一覧の上に専用の行を作らず、リスト名の行の右端にチェック欄と同じ四角を置く。表示の切り替えで通信しない。
  // 選ぶ表示（「選んで削除」など）の間は、選ぶ対象が変わらないよう出さない（D-100）。
  // D-265：代わりに同じ場所へ「チェック済みを選択」を置く。チェック済みがないとき・全部選んでいるときは押せない
  function renderShowCheckedToggle(className: string) {
    if (selecting) {
      if (checkedItems.length === 0) return null;
      const allCheckedSelected = checkedItems.every(
        (item) =>
          selectedItemIds.has(item.id) ||
          (item.group_id !== null && selectedGroupIds.has(item.group_id)),
      );
      return (
        <button
          type="button"
          onClick={selectCheckedItems}
          disabled={bulkDeleting || transfer !== null || allCheckedSelected}
          className={`btn-outline btn-sm tap-target whitespace-nowrap ${className}`}
        >
          チェック済みを選択
        </button>
      );
    }
    if (!hasCheckedToShow) return null;
    return (
      <ShowCheckedToggle
        id={showCheckedSwitchId}
        on={showChecked}
        count={checkedItems.length}
        className={className}
        onToggle={() => setShowChecked(!showChecked)}
      />
    );
  }

  function renderCombinedHeader(frame: CombinedFrame) {
    return (
      <div
        data-split-head
        // D-193：まとめ表示の通常表示では、上に残る「←」の行のすぐ下に残す（分割表示はリストの入れ物の上端、0px）
        className="sticky top-[var(--combined-pinned-top,0px)] z-20 -mx-5 flex min-h-12 shrink-0 items-center gap-1 border-b border-line bg-background px-5 lg:mx-0 lg:px-0 large:min-h-14 xlarge:min-h-16"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 py-0.5">
          <h2
            id={combinedHeadingId}
            className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-1 text-lg font-medium xsmall:text-base large:text-xl xlarge:text-2xl"
          >
            {/* D-148：行き先に骨組み（loading.tsx）があるので、先読みは骨組みまでで、ページの読み込み（D-36）は押してから行う。
              骨組みの見出しには、このリストの名前・カテゴリー・状態の印を出す */}
            <AppLink
              href={listPagePath(`/lists/${list.id}`, {
                combinedViewId: frame.viewId,
              })}
              onClick={() =>
                rememberOpeningTitle(`/lists/${list.id}`, {
                  title: meta.title,
                  listBadges: { category: meta.category.name, ...listStatus },
                })
              }
              className="min-w-0 wrap-break-word underline-offset-4 press-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {meta.title}
            </AppLink>
            {/* D-110 と同じく、件数はたたんだときだけ薄い色で出す */}
            {frame.collapsed && (
              <span className="shrink-0 text-sm font-normal whitespace-nowrap text-faint">
                （{visibleItems.length}件）
              </span>
            )}
          </h2>
          {/* 収まらない印はまとまりごと次の行に回す。下の切り替えと同じく、リスト名の字面に合わせて1px下げる（D-139）。 */}
          {(listStatus.isPublic ||
            listStatus.hasShareLink ||
            listStatus.isCollaborating ||
            listStatus.isInviting) && (
            <span className="flex shrink-0 translate-y-px items-center gap-1">
              <ListBadges {...listStatus} />
            </span>
          )}
        </div>
        {/* D-274：右端の矢印は、下に並ぶグループの見出しの矢印と同じ列にそろえる（右へはみ出させない） */}
        <div className="flex shrink-0 items-center">
          {/* D-139：たたんでいる間は中身を出さないので置かない。見出しの字面（行の真ん中より少し下）に合わせて1px下げる */}
          {!frame.collapsed &&
            renderShowCheckedToggle("shrink-0 translate-y-px")}
          {/* D-154（利用者の指示）：いちばん下までスクロールしなくても持ち物を足せるよう、見出しに「＋」を置く。
            押すと、このリストの一覧の最後の追加欄を開く。たたんでいる間と選ぶ表示の間は出さない */}
          {!frame.collapsed && !selecting && (
            <button
              type="button"
              aria-label={`${meta.title}に項目を追加`}
              onClick={(event) => addItemRow.current?.openFromButton(event)}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-brand press hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Icon name="plus" className="size-5" />
            </button>
          )}
          <button
            type="button"
            aria-expanded={!frame.collapsed}
            aria-controls={combinedContentId}
            aria-label={
              frame.collapsed ? `${meta.title}を開く` : `${meta.title}をたたむ`
            }
            onClick={frame.onToggleCollapsed}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-brand press hover:bg-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Icon
              name="chevron"
              className={`size-5 transition-transform duration-200 ${frame.collapsed ? "-rotate-90" : ""}`}
            />
          </button>
        </div>
      </div>
    );
  }

  // 画面下の通知・エラー・選ぶ表示の操作。SC-07 は画面下に固定して出し、まとめ表示（D-124）は画面に1つの欄へ出す
  function placeFooter(body: ReactNode): ReactNode {
    if (!combined) {
      if (!body && !savedBarVisible) return null;
      // D-134（利用者の指示）：SC-07 では「よく使う項目から追加」を画面の下の細い帯の右端に固定する。
      // 通知・選ぶ表示の操作があるときは、その下に並べる（重ねない）。iPhone の下の余白もとる
      return (
        <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background pb-[env(safe-area-inset-bottom)] sm:border-x">
          {/* D-154（利用者の指示）：いちばん下までスクロールしなくても持ち物を足せるよう、帯のすぐ上の右端に丸い「＋」を
              浮かべる。押すと一覧の最後の追加欄を開く（空きを押して開く操作も残す）。帯と同じく、選ぶ表示の間と、
              スマホで入力している間は出さない。左スワイプのボタンを開いている間も出さない：「＋」の高さにある行では
              右端の「削除」に重なり、「削除」を押したつもりで追加欄が開くため（帯は残す、D-269） */}
          {savedBarVisible && !swipeRowOpen && (
            <div className="pointer-events-none absolute right-5 bottom-full mb-3">
              <button
                type="button"
                aria-label="項目を追加"
                onClick={(event) => addItemRow.current?.openFromButton(event)}
                className="pointer-events-auto add-button"
              >
                <Icon name="plus" className="size-7" />
              </button>
            </div>
          )}
          {body}
          {savedBarVisible && (
            <div
              className={`flex items-center justify-between gap-3 px-5 py-2 ${body ? "border-t border-line-soft" : ""}`}
            >
              {scrolledDown ? (
                // 「選んで追加」と同じ控えめな形にし、矢印だけ緑にする
                <button
                  type="button"
                  onClick={scrollToTop}
                  className="tap-target flex min-h-8 items-center gap-1.5 rounded-full border border-line-soft bg-sunken px-3 text-sm text-muted press hover:border-line hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <Icon name="arrow-up" className="size-4 text-brand" />
                  {/* D-252：幅359px以下では「隠した項目・グループ」「選んで追加」と1行に並ぶよう、矢印だけにする（読み上げは残す） */}
                  <span className="max-[359px]:sr-only">先頭へ</span>
                </button>
              ) : (
                <span />
              )}
              {/* D-252（利用者が案から選んだ）：「隠した項目・グループ」は「選んで追加」の左 */}
              <div className="flex items-center gap-3">
                {hiddenButton}
                {savedItemsButton}
              </div>
            </div>
          )}
        </div>
      );
    }
    return body && combined.footer ? createPortal(body, combined.footer) : null;
  }

  const FrameTag = combined ? "section" : "div";
  // D-268：メンバーがいる間だけ出す（最後の1人を外した直後は、読み直しを待たずに消す）
  const memberLegend = memberCount > 0 && members.length > 0 && (
    <MemberLegend members={members} />
  );
  // SC-07 のリスト名の行の右端に置く切り替え（D-139）
  const showCheckedToggle = renderShowCheckedToggle("");

  return (
    <>
      {/* 選ぶ表示の操作や通知を出している間は、最後の行が固定表示に隠れないよう余白をとる。
          まとめ表示（D-124）では、余白は画面の側でとる */}
      <FrameTag
        aria-labelledby={combined ? combinedHeadingId : undefined}
        className={
          combined
            ? "flex flex-col gap-3 split:min-h-0 split:flex-1 split:gap-0"
            : // D-134：画面の下まで広げ、一覧の下の空き（押すと追加）が画面の下まで届くようにする。
              // 下の帯だけのときは、空きの高さで一覧の最後が帯に隠れないようにしている
              `flex flex-1 flex-col gap-4 ${footerVisible ? "pb-40" : ""}`
        }
      >
        {combined ? (
          renderCombinedHeader(combined)
        ) : (
          <>
            {/* SC-07-4・D-73：「…」は「←」と同じ行の右端に置き、リスト名に横幅をすべて使う。
            「…」は「←」の丸と同じ44pxの高さで、中央をそろえる（D-162）。
            D-154（利用者の指示）：この行はスクロールしても画面の上に残し、リスト名が隠れたら印の場所にリスト名を出す。
            上に残ったときの上下の余白（8px）は、今までの位置を変えないよう負の余白と組にする */}
            <PinnedTopRow
              className="-mt-2 items-start py-2"
              back={backHref !== undefined && <BackLink href={backHref} />}
              heading={{ id: pageHeadingId, title: meta.title }}
              middle={
                // SC-07-2（利用者の指示）：カテゴリーと状態の印は「←」の横の空きに置き、リスト名の下に行を増やさない。
                // 高さは「←」の丸（44px、D-162）にそろえ、中央を合わせる
                <p className="flex min-h-11 min-w-0 flex-wrap items-center gap-2">
                  <ListBadges category={meta.category.name} {...listStatus} />
                </p>
              }
              // 選ぶ表示の間は、ほかの操作をしない（D-100）
              end={
                !selecting && (
                  // D-184（利用者が案から選んだ）：「項目を整理」（グループ整理 SC-09 へ）は「…」のすぐ左にアイコンで置く。
                  // この行は上に残るので、長いリストでもどこからでも押せ、リスト名の幅も減らさない
                  <div className="flex items-start">
                    <OrganizeItemsLink
                      href={listPagePath(`/lists/${list.id}/grouping`, {
                        showChecked,
                        combinedViewId,
                      })}
                      disabled={reordering || groupChecking !== undefined}
                    />
                    <ListMenu
                      listId={list.id}
                      listTitle={meta.title}
                      showChecked={showChecked}

                      onChecksReset={handleChecksReset}
                      // D-142：「項目を全部削除」。隠れたチェック済み・たたんだグループの中も含めて全部
                      // D-250：隠した項目・グループは見えている分ではないので消さずに残す
                      allItemIds={items.map((item) => item.id)}
                      allGroupIds={groups.map((group) => group.id)}
                      hiddenCount={hiddenEntries.length}
                      onAllDeleted={handleBulkDeleted}
                      saving={reordering || groupChecking !== undefined}
                      canSelectToDelete={items.length > 0 || groups.length > 0}
                      onSelectToDelete={() => setSelectingMode(true)}
                      // SC-07-21・D-118：持ち物が1件以上あるときだけ選べる
                      canSelectToTransfer={items.length > 0}
                      onSelectToTransfer={() =>
                        setSelectingMode(true, "transfer")
                      }
                      publicListId={isPublic ? publicListId : null}
                      publicUpdatedAt={publicUpdatedAt}
                      publishDisabled={
                        publication.sending || publishBlocked || moderated
                      }
                      publishDescribedBy={
                        moderated ? moderatedNoticeId : undefined
                      }
                      // 公開の確認も「…」の中に置き、「キャンセル」で「…」を開き直す（D-73）
                      publication={publication}
                      // SC-07-4・F-29：限定公開のリンク。運営が非公開にしたリストでは作れない（D-114）
                      shareToken={shareToken}
                      onShareTokenChange={(token) => {
                        rememberShareLink(list.id, token !== null);
                        setShareToken(token);
                      }}
                      shareDisabled={moderated}
                      // D-118：運営が非公開にしたリストの持ち物はコピー・移動できない
                      transferDisabled={moderated}
                      onModerated={() => {
                        rememberPublishedList(list.id, null);
                        rememberShareLink(list.id, false);
                        setModerated(true);
                        setIsPublic(false);
                      }}
                      // SC-07-4・F-34：共同編集（D-119）
                      isOwner={list.is_owner}
                      memberCount={memberCount}
                      onMemberCountChange={(count) => {
                        rememberMemberCount(list.id, count);
                        setMemberCount(count);
                        // D-268：メンバーを外した・顔ぶれが変わっていたら、リスト名の下のメンバーと行の丸を読み直す
                        if (count !== memberCount) syncNow();
                      }}
                      invite={invite}
                      onInviteChange={(value) => {
                        rememberInvitation(list.id, value !== null);
                        setInvite(value);
                      }}
                      combinedViewId={combinedViewId}
                      // D-160：「テキストでコピー」。保存中・失敗した名前・メモの編集は、行と同じく書いた内容で出す。
                      // まだ保存できていない追加（D-149）は入れない
                      getTextSource={() => ({
                        title: meta.title,
                        groups,
                        items: withShownPlaces(allGroups, groups, items).map(
                          (item) =>
                            withUnsavedEdit(
                              item,
                              unsavedChanges.edits.get(item.id),
                            ),
                        ),
                      })}
                      canExportText={items.length > 0}
                      // D-279：「買い足し候補を上に表示」。くり返し使うリストで、端末に覚えた値を読めた後にだけ出す
                      restockBar={
                        restockBarOwner !== undefined && restockBar.memory
                          ? {
                              heading: reuseText.restockHeading,
                              shown: !restockBar.memory.off,
                              onChange: restockBar.setShown,
                            }
                          : undefined
                      }
                    />
                  </div>
                )
              }
            />

            {/* SC-07-2（利用者の指示）：リストをシンプルに見せるため、見出しはリスト名だけにする。
            持ち物の件数は出さない（D-95） */}
            <header className="flex flex-col gap-2">
              {/* D-265：選ぶ表示の「チェック済みを選択」はアイコンより幅を取るので、リスト名と並びきらないときは
                次の行の右へ回し、リスト名を細い列にしない */}
              <div
                className={`flex items-start justify-between gap-3 ${selecting ? "flex-wrap gap-y-3" : ""}`}
              >
                <h1
                  id={pageHeadingId}
                  className="min-w-0 text-2xl font-medium wrap-break-word"
                >
                  {meta.title}
                </h1>
                {/* D-139：リスト名の1行目の字面（行の真ん中より少し下）にそろえて1.5px下げ、押せる範囲（44px）は上下の余白に重ねる */}
                {showCheckedToggle && (
                  <div
                    className={`-my-1.5 flex shrink-0 translate-y-[1.5px] ${selecting ? "ml-auto" : ""}`}
                  >
                    {showCheckedToggle}
                  </div>
                )}
              </div>
              {moderated && <ModeratedNotice id={moderatedNoticeId} />}
            </header>

            {/* SC-07-3：説明文があるときだけ。途中の改行はそのまま見せる */}
            {meta.description && (
              <p className="whitespace-pre-wrap">{meta.description}</p>
            )}
            {/* D-268（利用者の指示）：共同編集のリストは、リスト名（説明文があればその下）の下にメンバーを小さく並べる。
            リスト名に寄せて置き、一覧との間は今までどおり空ける */}
            {memberLegend && <div className="-mt-2">{memberLegend}</div>}
            {/* D-279（利用者の指示）：買い足し候補の行（SC-07-30）。リスト名（共同編集ではメンバー）の下に置き、
            一覧と一緒に動かす（上に固定しない）。候補が0件なら出さず、余白も残さない */}
            {restockBarOwner !== undefined && restockBarItems.length > 0 && (
              <RestockBarRow
                heading={reuseText.restockHeading}
                candidates={restockBarItems}
                onOpen={handleRestockOpen}
                onSkip={handleRestockSkip}
                script={
                  restockBar.memory === null
                    ? restockBarScript(
                        restockBarOwner,
                        list.id,
                        restockBarItems,
                      )
                    : undefined
                }
                idle={selecting}
              />
            )}
          </>
        )}

        {/* D-124：まとめ表示でリストをたたんだときは、中身を出さない。入力の途中の文字を
            残すため、外さずに隠す。SC-07 では入れ物を作らない（contents）ので、並びと余白は今までと同じ。
            D-125：分割表示では、この入れ物だけをスクロールさせる。端まで来ても、もう一方のリストや画面全体へ
            スクロールを伝えない。スクロール位置はまとめ表示の側で覚える（useSplitScrollMemory） */}
        <div
          id={combined ? combinedContentId : undefined}
          data-split-scroll={combined ? "" : undefined}
          className={
            combined?.collapsed
              ? "hidden"
              : `contents ${combined ? COMBINED_SPLIT_SCROLL : ""}`
          }
        >
          {/* D-268：まとめ表示では、それぞれのリストの見出しの下に、そのリストのメンバーを出す（中身と一緒に動く） */}
          {combined && memberLegend}
          {selecting && (
            // SC-07-18：「選んで削除」の選ぶ表示。隠したグループは出さない（D-101）
            <SelectionList
              groups={visibleGroups}
              // D-150：保存中・失敗した名前の編集は、行と同じく書いた名前で出す
              visibleItems={withShownPlaces(
                allGroups,
                visibleGroups,
                visibleItems,
              ).map((item) =>
                withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
              )}
              selectedItemIds={selectedItemIds}
              selectedGroupIds={selectedGroupIds}
              disabled={bulkDeleting || transfer !== null}
              onToggleItem={(itemId) =>
                setSelectedItemIds((current) => toggleInSet(current, itemId))
              }
              onToggleGroup={(groupId) =>
                setSelectedGroupIds((current) => toggleInSet(current, groupId))
              }
            />
          )}

          {/* 空のリストや選ぶ表示へ変わっても同じ入力行を残し、下書きと連続入力のカーソルを保つ。
            D-168：項目を動かしている間は、この中を Chrome の scroll anchoring の基準にしない（[overflow-anchor:none]）。
            上のグループの最後が画面の外にあるときにそこへ移すと、Chrome が見えている行を保とうとして上側をずらし、
            指の下が元のグループのままになって、移す・戻すを止まらずに繰り返す（描き直しの上限を超えてエラー画面になる）。
            ふだんは切らない（ほかの人の追加などで上が伸びたときに、見ている位置を保つため） */}
          <div
            className={
              selecting
                ? "hidden"
                : `flex flex-col gap-3 ${draggingItemId !== null ? "[overflow-anchor:none]" : ""}`
            }
          >
            {/* SC-07-11・D-101（利用者の指示）：全部チェック済みで何も見えなくなっても案内の文は出さない。
              リスト名の横の「チェック済みを表示」で隠していることが分かり、文が重なるため */}
            <DndContext
              id={dndId}
              sensors={sensors}
              collisionDetection={detectSortTarget}
              // 表示件数が変わった未分類も、持ち物の移動先として測り直す（D-98）。
              measuring={{
                droppable: { strategy: MeasuringStrategy.Always },
              }}
              modifiers={
                combined?.split ? SPLIT_DRAG_MODIFIERS : DRAG_MODIFIERS
              }
              accessibility={{
                announcements: itemSortAnnouncements(sortableItems, groups),
                screenReaderInstructions,
              }}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragEnd={(event) => void handleDragEnd(event)}
              onDragCancel={clearDragState}
            >
              {/* D-98・D-101：表示中のグループだけを並べ替える。D-295：未分類の項目は、グループの間・上・いちばん下に置ける。 */}
              <SortableContext
                items={sortBlocks.map(blockId)}
                strategy={verticalListSortingStrategy}
              >
                {visibleGroups.map((group) => (
                  <Fragment key={group.id}>
                    {renderUngroupedAbove(group.id)}
                    {renderSection(group.id, group.name)}
                  </Fragment>
                ))}
              </SortableContext>
              {renderSection(null, "未分類")}
              {unmatchedAdds.length > 0 && (
                <ul aria-label="追加先が見つからない項目">
                  {unmatchedAdds.map(renderPendingAddition)}
                </ul>
              )}
              {!draggingGroup && (
                <DragOverlay adjustScale={false}>
                  {draggingItem && (
                    // 浮かせた行は左端のチェック欄が縁に付いて窮屈に見えるので、左に余白をとって角を丸める（利用者の指示）。
                    // 縁取りは ring にして、元の行と高さを変えない（D-98）
                    <div
                      aria-hidden="true"
                      className="flex min-h-12 items-center gap-2 rounded-lg bg-background py-0.5 pl-1.5 shadow-md ring-1 ring-line xsmall:min-h-10 large:min-h-14 xlarge:min-h-16"
                    >
                      <input
                        type="checkbox"
                        checked={draggingItem.is_checked}
                        readOnly
                        tabIndex={-1}
                        className="size-5 shrink-0 large:size-6 xlarge:size-7"
                      />
                      <span className="min-w-0 flex-1 wrap-break-word xsmall:text-sm large:text-lg xlarge:text-xl">
                        {draggingItem.name}
                      </span>
                      {/* 元の行と同じ寸法で動かす（D-98）ので、行の「…」と同じ大きさにする（文字の大きさに合わせる、D-135）。
                          D-190：指の端末では元の行に「…」がないので出さない */}
                      <span className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-muted xsmall:min-h-9 large:min-h-13 xlarge:min-h-15 pointer-coarse:hidden">
                        …
                      </span>
                    </div>
                  )}
                </DragOverlay>
              )}
            </DndContext>
          </div>

          {/* D-134（利用者の指示）：SC-07 では、一覧の下から画面の下までの空きを押しても追加欄を開く
              （iPhone のリマインダーと同じ）。何も描かない。キーボード・読み上げは一覧の下の「項目を追加」を使う。
              下の帯（約50px）と右下の「＋」（D-154）・iPhone の下の余白に、一覧の最後と開いた追加欄が隠れないよう、
              空きの高さを最低96pxとる（パソコンでいちばん下までスクロールしても、追加欄の下を「＋」の上まで空けられる） */}
          {!combined && !selecting && (
            <div
              aria-hidden="true"
              onClick={(event) => addItemRow.current?.openFromTap(event)}
              className="min-h-24 flex-1 cursor-text"
            />
          )}

          {/* SC-07-26・D-161：追加欄に2行以上を貼り付けたときの「まとめて追加」。保存できてから一覧に出す（API-74） */}
          {pasted !== null && (
            <PasteItemsDialog
              listId={list.id}
              text={pasted.text}
              intoGroupName={
                groups.find((group) => group.id === pasted.groupId)?.name
              }
              // D-250：同じ名前の隠したグループにも入る（Laravel が名前で探す）ので、名前・数・件数は全部で数える
              groupNames={allGroups.map((group) => group.name)}
              itemCount={allItems.length}
              onAdded={handlePasted}
              onPasteAsOne={() => {
                const text = asOneLine(pasted.text);
                const row = pastedRowRef();
                // ダイアログを先に閉じてから追加欄へカーソルを移す（開いている間はほかへカーソルを移せない）
                flushSync(() => setPasted(null));
                row.current?.finishPaste(text);
              }}
              onCancel={(byEscape) => {
                const row = pastedRowRef();
                flushSync(() => setPasted(null));
                row.current?.finishPaste(undefined, byEscape);
              }}
            />
          )}

          {panelOpen && (
            <SavedItemPanel
              listId={list.id}
              listCategoryId={meta.category.id}
              categories={categories}
              reuseWords={reuseText}
              // D-270・D-273・D-278・D-286：くり返し使うリストだけ「いつもの」を出す。保存中・失敗した名前の編集は行と同じく書いた内容で出す。
              // D-285・D-293：隠した項目も、隠したグループの中の項目も出す
              // D-279：上の行のために選んだ買い足し候補があれば、同じものを使う（2回選ばない）
              usual={
                recurring
                  ? usualShopping(
                      allGroups,
                      usualItems,
                      today,
                      restock ?? undefined,
                    )
                  : null
              }
              showAllRestock={panelShowsAllRestock}
              canReadPhoto={canReadPhoto && !combined}
              isFakeAi={isFakeAi}
              onClose={() => setPanelOpen(false)}
              photoTarget={photoTarget}
              onAdded={(result) => handlePanelAdded(result, false)}
              onPhotoAdded={(result) => handlePanelAdded(result, true)}
              onPhotoOutOfDate={() => syncNow()}
              onHistoryChanged={applyHistoryChange}
              onHistoryOutOfDate={() => syncNow()}
              onReuseUndone={(saved, reopened) => {
                applyHistoryChange(saved);
                applyGroupHiddenAgain(saved, reopened);
              }}
              onListReloaded={(latest) => {
                // SC-08-6：409 で読み直した最新の持ち物を表示する。表示切替は残す。
                // API-29 が返さない値（チェックした人・普段の購入間隔など）は前のまま。
                // 前回のチェックが変わっていた項目は、チェックした人・間隔も変わっているので引き継がない
                // （ほかの人の丸を残さない。次の API-07 の読み直しで入る）
                setItems((current) => {
                  const before = new Map(
                    current.map((item) => [item.id, item]),
                  );
                  return latest.map((item) => {
                    const old = before.get(item.id);
                    const kept = keepOmittedFields(item, old);
                    return old?.last_checked_at === item.last_checked_at
                      ? kept
                      : {
                          ...kept,
                          checked_by: null,
                          purchase_interval_days: null,
                        };
                  });
                });
              }}
            />
          )}

          {savingGroup && (
            <SaveGroupDialog
              key={savingGroup.id}
              group={savingGroup}
              // D-172：中の項目は保存した順に、隠れているチェック済みも入れる。保存中・失敗した名前の編集は
              // 行と同じく書いた名前で入れ、まだ保存できていない追加（D-149）は入れない（テキストでコピー、D-160 と同じ）
              items={items
                .filter((item) => item.group_id === savingGroup.id)
                .sort(byListOrder)
                .map((item) =>
                  withUnsavedEdit(item, unsavedChanges.edits.get(item.id)),
                )}
              categories={categories}
              defaultCategoryId={meta.category.id}
              onClose={() => cancelRowMenuDialog(() => setSavingGroupId(null))}
              onSaved={() => {
                setSavingGroupId(null);
                // SC-07-27・共通4：保存できたら知らせる。グループそのものは変わらない（D-66）
                setNotice("保存しました。");
              }}
            />
          )}

          {historyItem && (
            <CheckHistoryDialog
              key={historyItem.id}
              listId={list.id}
              itemId={historyItem.id}
              itemName={historyItem.name}
              // 開いた後にチェックの保存が終わっても、履歴と合う値を出す。
              // D-286：オフにした直後で、まだ読み直していない前の間隔が残っていても、オフのリストには出さない
              intervalDays={
                recurring
                  ? allItems.find((item) => item.id === historyItem.id)
                      ?.purchase_interval_days
                  : null
              }
              onChanged={applyHistoryChange}
              onOutOfDate={() => syncNow()}
              onClose={() => cancelRowMenuDialog(() => setHistoryItem(null))}
            />
          )}

          {savingItem && (
            <SaveItemDialog
              key={savingItem.id}
              item={savingItem}
              categories={categories}
              defaultCategoryId={meta.category.id}
              onClose={() => cancelRowMenuDialog(() => setSavingItem(null))}
              onSaved={() => {
                setSavingItem(null);
                // SC-07-17・共通4：保存できたら知らせる。保存した持ち物そのものは変わらない（D-66）
                setNotice("保存しました。");
              }}
            />
          )}
        </div>
      </FrameTag>

      {placeFooter(
        footerVisible && (
          <div className="flex flex-col gap-2 px-5 py-3">
            {/* D-124：まとめ表示では、どのリストの知らせかが分かるようにリスト名を添える */}
            {combined && (
              <p className="text-xs font-medium text-muted wrap-break-word">
                {meta.title}
              </p>
            )}
            {/* D-302：通信できなくて送っていないチェックがある間、出し続ける（失敗ではないので赤くしない）。送れたら消す。
                スマホ幅では1行に入らないので、文の切れ目で折り返す */}
            {unsentCheckCount > 0 && (
              <p role="status" className="text-sm">
                <span className="inline-block">
                  送っていないチェックが{unsentCheckCount}件あります。
                </span>
                <span className="inline-block">通信が戻ると送ります。</span>
              </p>
            )}
            {notice && (
              // D-191：通知の操作は小さなボタンにし、文の右に並べる（入らなければ次の行）
              <p
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
              >
                {typeof notice === "string" ? (
                  notice
                ) : "href" in notice ? (
                  <>
                    {notice.text}
                    <AppLink
                      href={notice.href}
                      prefetch={false}
                      className="btn-outline btn-sm tap-target"
                    >
                      開く
                    </AppLink>
                  </>
                ) : "recheck" in notice ? (
                  <>
                    {notice.text}
                    <button
                      type="button"
                      onClick={() => handleRecheckUsual(notice.recheck)}
                      className="btn-outline btn-sm tap-target"
                    >
                      {notice.undoLabel ?? "元に戻す"}
                    </button>
                  </>
                ) : (
                  <>
                    {notice.text}
                    <button
                      type="button"
                      onClick={() => handleRestoreItem(notice.restore)}
                      className="btn-outline btn-sm tap-target"
                    >
                      元に戻す
                    </button>
                  </>
                )}
              </p>
            )}
            {restoreError && (
              <p role="alert" className="text-sm text-danger">
                {restoreError}
              </p>
            )}
            {reorderError && (
              <p role="alert" className="text-sm text-danger">
                {reorderError}
              </p>
            )}
            {groupCheckError && (
              <p role="alert" className="text-sm text-danger">
                {groupCheckError}
              </p>
            )}
            {selecting && selectPurpose === "transfer" ? (
              // SC-07-21・D-118：選んだ件数と「キャンセル」「移動」「コピー」（取りやめるボタンは「キャンセル」にそろえる、D-73）。グループそのものは写さないので件数だけ出す。
              // スマホ幅で並びきらないときは、件数を上の行に出す
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p role="status">{targetItemIds.length}件選択中</p>
                <div className="ml-auto flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectingMode(false)}
                    disabled={transfer !== null}
                    className="btn-outline"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTransfer({ mode: "move", itemIds: targetItemIds })
                    }
                    disabled={transfer !== null || targetItemIds.length === 0}
                    className="btn-outline"
                  >
                    移動
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTransfer({ mode: "copy", itemIds: targetItemIds })
                    }
                    disabled={transfer !== null || targetItemIds.length === 0}
                    className="btn-primary"
                  >
                    コピー
                  </button>
                </div>
              </div>
            ) : selecting ? (
              // SC-07-18：選ぶ表示の間は、追加欄の代わりに選んだ件数と「削除」「キャンセル」を出す
              <div className="flex items-center justify-between gap-3">
                <p role="status">
                  {targetItemIds.length}件選択中
                  {selectedGroupIds.size > 0 &&
                    `（グループ${selectedGroupIds.size}件）`}
                </p>
                <div className="flex shrink-0 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectingMode(false)}
                    disabled={bulkDeleting}
                    className="btn-outline"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkDeleteError(null);
                      setConfirmingDelete(true);
                    }}
                    disabled={
                      bulkDeleting ||
                      (targetItemIds.length === 0 &&
                        selectedGroupIds.size === 0)
                    }
                    className="btn-danger"
                  >
                    削除
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ),
      )}

      {/* SC-07-21・D-118：移し先を選ぶ。このダイアログが確認を兼ねる */}
      {transfer && (
        <TransferItemsDialog<ItemTransferResult>
          listId={list.id}
          listTitle={meta.title}
          itemIds={transfer.itemIds}
          mode={transfer.mode}
          submitPath={`/lists/${list.id}/items/${transfer.mode}`}
          onDone={(result) =>
            handleTransferred(transfer.mode, transfer.itemIds, result)
          }
          onCancel={() => setTransfer(null)}
          onModerated={() => {
            rememberPublishedList(list.id, null);
            rememberShareLink(list.id, false);
            setModerated(true);
            setIsPublic(false);
          }}
        />
      )}

      {/* SC-07-19：まとめて削除の確認。元に戻せないことを伝える（D-100） */}
      <ConfirmDialog
        open={confirmingDelete}
        {...bulkDeleteConfirmation()}
        caution="※ 削除すると元に戻せません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={bulkDeleting}
        destructive
        error={bulkDeleteError}
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setConfirmingDelete(false)}
      />

      {/* D-105・D-275：見出しの左スワイプ・「…」の「削除」からのグループの削除の確認。中の持ち物も消え、元に戻せないことを伝える */}
      <ConfirmDialog
        open={swipeDeleteGroup !== null}
        title="グループの削除"
        message={swipeDeleteMessage()}
        caution="※ 削除すると元に戻せません。"
        confirmLabel="削除する"
        cancelLabel="キャンセル"
        busy={bulkDeleting}
        destructive
        error={bulkDeleteError}
        onConfirm={() => void handleSwipeGroupDelete()}
        onCancel={() => {
          setSwipeDeleteGroup(null);
          setBulkDeleteError(null);
          // D-257・D-275：見出し・「隠した項目・グループ」の一覧の「…」から開いたときは、その「…」を開き直す（D-189）
          swipeDeleteGroup?.reopenMenu?.();
        }}
      />
    </>
  );
}

// V-10・V-17：並べ替えの送信が正しくないのは、ほかの画面で持ち物やグループが変わったときなので、読み直しを案内する
function reorderErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "validation_error") {
    return "並べ替える項目の情報が正しくありません。リストを読み直してください。";
  }

  return NETWORK_ERROR_MESSAGE;
}

// D-250：隠したグループに入れた項目の知らせ。入れていなければ空
function hiddenGroupNotice(count: number): string {
  return count > 0 ? `${count}件は隠したグループに入りました。` : "";
}

// D-250・V-44：隠す・再表示の保存に失敗したとき。入力の違反は Laravel の文を出す
function hiddenErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "validation_error") {
    return (
      error.errors.is_hidden?.[0] ??
      // V-49：「すべて再表示」（API-98）
      error.errors.item_ids?.[0] ??
      error.errors._form?.[0] ??
      error.message
    );
  }
  return NETWORK_ERROR_MESSAGE;
}

// D-166：項目をグループにする（V-35）・グループを項目にする（V-36、安全上限と1時間の回数、D-97）
function convertErrorMessage(error: unknown): string {
  const limit =
    error instanceof ApiError ? itemAdditionLimitMessage(error) : null;
  return limit ?? groupFromItemErrorMessage(error);
}

// V-35：グループ名にできない名前（予約名・同名）とグループの数は、その理由を出す。ほかは読み直しを案内する
function groupFromItemErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "validation_error") {
    return (
      error.errors.name?.[0] ??
      error.errors._form?.[0] ??
      "リストの情報を読み直してください。"
    );
  }

  return NETWORK_ERROR_MESSAGE;
}

// V-18：グループの順番の送信が正しくないのは、ほかの画面でグループが増減したときなので、読み直しを案内する
function groupOrderErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "validation_error") {
    return "リストの情報を読み直してください。";
  }

  return NETWORK_ERROR_MESSAGE;
}

// V-19：まとめてチェックの送信が正しくないのは、ほかの画面で持ち物が増減したときなので、読み直しを案内する
function groupCheckErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === "validation_error") {
    // V-23：空グループに持ち物が入った場合は、確定した項目別の文言を保つ。
    return (
      error.errors.is_checked?.[0] ??
      "チェックする項目の情報が正しくありません。リストを読み直してください。"
    );
  }

  return NETWORK_ERROR_MESSAGE;
}

/**
 * D-198：リストの中身の印。サーバーがリストの更新日時を新しくする変更（リスト名・説明・カテゴリー・「くり返し使うリスト」の設定・グループ・項目の名前・メモ・並び・所属・追加・削除）
 * だけを入れ、チェックは入れない（D-25：チェックだけでは更新日時を変えない）
 */
function contentMarkOf(
  meta: Pick<
    PackingListDetail,
    | "title"
    | "description"
    | "category"
    | "is_recurring"
    | "is_recurring_chosen"
  >,
  groups: PackingListGroup[],
  items: PackingListItem[],
): string {
  return JSON.stringify([
    meta.title,
    meta.description,
    meta.category.id,
    // D-286：利用者が選んだ設定だけを入れる。選んでいないリストの今の設定はカテゴリーで決まるので、上のカテゴリーで足りる
    // （API が設定を返し始めただけで、中身が変わったことにしない）
    meta.is_recurring_chosen ? meta.is_recurring : null,
    groups.map((group) => [group.id, group.name]),
    items.map((item) => [
      item.id,
      item.name,
      item.memo,
      item.group_id,
      item.above_group_id,
    ]),
  ]);
}
