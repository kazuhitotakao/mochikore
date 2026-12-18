"use client";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  getClientRect,
  useDndContext,
  useDraggable,
  useDroppable,
  type Active,
  type Announcements,
  type CollisionDetection,
  type Collision,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type KeyboardCodes,
  type KeyboardCoordinateGetter,
  type MeasuringConfiguration,
  type ScreenReaderInstructions,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { BackArrow } from "@/components/BackLink";
import { PinnedTopRow } from "@/components/PinnedTopRow";
import { goBackTo } from "@/lib/backNavigation";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  GROUPING_TOUCH_DELAY_MS,
  useDragSensors,
} from "@/components/dragSensors";
import { Icon } from "@/components/Icon";
import { SwitchIndicator } from "@/components/SwitchIndicator";
import { useDismiss } from "@/components/useDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type {
  GroupCheckMode,
  GroupingSaveResult,
  GroupingState,
  PackingListItem,
  SavedGroup,
} from "@/types/api";
import {
  addedItemKey,
  draftFrom,
  isAddedItem,
  rebaseDraft,
  rebaseHistory,
  sameDraft,
  withoutItems,
  type Draft,
} from "./draft";
import {
  AddItemField,
  commitOpenAddField,
  focusOpenAddField,
  keepAddFieldProps,
} from "./AddItemField";
import {
  CHIP_GAP_ATTR,
  CHIP_LIST_ATTR,
  CHIP_SEQ_ATTR,
  chipListHeights,
  DROP_KEY_ATTR,
  dropHitAt,
  NEW_GROUP_DROP_ATTR,
  keyboardCandidates,
  MOTION_ATTR,
  motionShift,
  placeItems,
  samePlacement,
  type DropHit,
  type Placement,
} from "./chipPlacement";
import { GroupNameDialog } from "./GroupNameDialog";
import { useDragMotion } from "./useDragMotion";
import { rememberGrouping } from "./groupingSnapshot";
import { MoveItemDialog } from "./MoveItemDialog";
import {
  SavedGroupCandidates,
  type CandidatesState,
} from "./SavedGroupCandidates";
import { SelectMark } from "@/features/lists/SelectionList";
import { ShowCheckedToggle } from "@/features/lists/ShowCheckedToggle";
import { RepeatGroupsToggle } from "@/features/lists/RepeatGroupsToggle";
import { repeatItemVisibility } from "@/features/lists/repeatItemVisibility";
import { useHiddenRepeatGroups } from "@/features/lists/useHiddenRepeatGroups";
import { RepeatBadge } from "@/features/lists/RepeatBadge";
import { listPagePath } from "@/features/combined-views/returnPath";
import { useRemoteListSync } from "@/features/lists/useRemoteListSync";
import type { RealtimeConfig } from "@/lib/realtime/types";
import { MAX_GROUPS } from "./validation";
import { forgetSavedCandidates } from "@/features/saved-items/savedCandidates";
import {
  ITEM_LIMIT_MESSAGE,
  itemAdditionLimitMessage,
} from "@/features/lists/itemErrors";

// V-13：分類の保存（API-30）の競合
const CONFLICT_MESSAGE = "リストが変更されています。読み直してください。";
// F-35・D-119：共同編集で保存が競合したとき。下書きは残し、ほかのメンバーの変更を取り込んでから送り直してもらう
const MERGED_MESSAGE =
  "ほかのメンバーの変更を取り込みました。内容を確かめて、もう一度「←」で戻ると保存します。";

// 02_画面配置 共通4：結果の通知は数秒で消す
const NOTICE_DURATION_MS = 5000;

// 未分類の欄を表す、ドラッグの置き場所のID
const UNGROUPED_DROP_ID = "ungrouped";
// D-185：「＋ グループを追加」を表す、ドラッグの置き場所のID
const NEW_GROUP_DROP_ID = "new-group";

// D-97：1つのリストに入れられる項目（削除していないもの）の安全上限。D-183 で足すときに先に確かめる
const MAX_ITEMS_PER_LIST = 2000;

// D-183：足した項目（保存前）。名前のほかは、チェックなし・メモなしの新しい項目として出す
function addedItem(id: number, name: string): PackingListItem {
  return {
    id,
    name,
    memo: null,
    group_id: null,
    sort_order: 0,
    is_checked: false,
    is_repeating: false,
    last_checked_at: null,
  };
}

// 丸と未分類の欄に持たせる、置いたときの移し先（groupKey が null なら未分類）。
// newGroup は「＋ グループを追加」（新しいグループを作って入れる、D-185）
type DropData = { groupKey: string | null; label: string; newGroup?: true };

// D-98：丸もドラッグして順番を変えるので、持ち物のID（数）と分けた文字のIDにする
const CIRCLE_PREFIX = "circle-";

function circleId(key: string): string {
  return `${CIRCLE_PREFIX}${key}`;
}

function isCircleId(id: UniqueIdentifier): boolean {
  return typeof id === "string" && id.startsWith(CIRCLE_PREFIX);
}

// 持ち物をドラッグしているときだけ、移し先の枠を強調する（丸を動かしているときは強調しない）
function isItemDrag(active: Active | null): boolean {
  return active !== null && !isCircleId(active.id);
}

// 画面読み上げで伝える文。dnd-kit の既定は英語なので、日本語にする
const screenReaderInstructions: ScreenReaderInstructions = {
  draggable:
    "項目でEnterキーを押すと、その項目を選びます（もう一度押すと外します）。選んだ項目は、画面下の「移し先を選ぶ」から移せ、「削除」で消せます。項目を並べ替えるときやグループへ移すときは、スペースキーで持ち上げ、矢印キーで置く場所を選び、スペースキーで置くこともできます。選んだ項目を持ち上げて置くと、選んだ項目をまとめて置きます。丸を動かすときは、丸でスペースキーを押して持ち上げ、矢印キーで動かします。Escキーでやめます。",
};

// SC-09-7（利用者の指示）：持ち物の Enter キーは選ぶのに使うので、キーボードで持ち上げるのはスペースキーだけにする（D-112）
const KEYBOARD_CODES: KeyboardCodes = {
  start: ["Space"],
  cancel: ["Escape"],
  end: ["Space", "Enter", "Tab"],
};

// スマホで0.1秒（D-181）より長く押すとドラッグが始まり、押した操作（click）が届かない。
// 動かさずに離したときは、短く押したときと同じく移し先を選べるようにする（利用者の指示）。値は指のぶれの許容と同じ
const TAP_TOLERANCE_PX = 5;

function isTouchTap(event: DragEndEvent): boolean {
  return (
    "touches" in event.activatorEvent &&
    Math.hypot(event.delta.x, event.delta.y) < TAP_TOLERANCE_PX
  );
}

// 移した持ち物がたたんだグループに隠れたときは、その枠へカーソルを戻す（SC-09、利用者の指示）。
// D-231：幅359px以下で「すべてたたむ」の上に重ねるアイコン。見える形を下寄せにし、押せる範囲は上へ広げる
const NARROW_UPPER = "max-[359px]:items-end max-[359px]:pb-1";

// D-231：隠している繰り返し利用の丸に入ったときに添える理由（SC-07 の D-195 と同じ文）
const HIDDEN_REPEAT_NOTE = "繰り返し利用のグループは隠しています。";

function focusItemChip(itemId: number, targetKey: string | null) {
  requestAnimationFrame(() => {
    const item = document.querySelector<HTMLElement>(
      `[data-item-chip="${itemId}"]`,
    );
    if (item && item.getClientRects().length > 0) {
      item.focus();
    } else if (targetKey !== null) {
      document
        .querySelector<HTMLElement>(`[data-group-key="${targetKey}"]`)
        ?.focus();
    }
  });
}

// SC-09-13・D-112：選んだ持ち物が全部同じ所属ならその所属、ばらばらなら undefined（移し先の一覧の「今ここ」）
function sharedKeyOf(
  items: PackingListItem[],
  assignment: Record<number, string | null>,
): string | null | undefined {
  const keys = new Set(items.map((item) => assignment[item.id] ?? null));
  return keys.size === 1 ? [...keys][0] : undefined;
}

// D-180：項目は、指（キーボードは動かしている項目の真ん中）のある丸・未分類の欄の、置く位置を決める（chipPlacement）。
// 相手の欄を over にし、置く位置は data に持たせる。欄の外なら相手なし（離しても移さない、D-58）。
// 丸を動かしているときは、ほかの丸のうちいちばん近いものと入れ替える（D-98）
const detectDropArea: CollisionDetection = (args) => {
  if (isCircleId(args.active.id)) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((container) =>
        isCircleId(container.id),
      ),
    });
  }
  const rect = args.collisionRect;
  const hit = dropHitAt(
    args.pointerCoordinates ?? {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    },
  );
  if (!hit) return [];
  const id =
    "newGroup" in hit
      ? NEW_GROUP_DROP_ID
      : hit.groupKey === null
        ? UNGROUPED_DROP_ID
        : circleId(hit.groupKey);
  return [{ id, data: { hit } }];
};

// D-227：つかんだもの（項目・丸）の位置は、欄がなめらかに動いている途中でも、動き終わった後の位置で測る。
// 離したときに浮かぶ名前が向かう先（dnd-kit が測る）を、項目が最後に止まる位置にそろえるため
const DRAG_MEASURING: MeasuringConfiguration = {
  draggable: {
    measure: (node) => {
      const rect = getClientRect(node, { ignoreTransform: true });
      const shift = motionShift(node.parentElement);
      return {
        ...rect,
        top: rect.top - shift.y,
        bottom: rect.bottom - shift.y,
        left: rect.left - shift.x,
        right: rect.right - shift.x,
      };
    },
  },
};

function hitOf(collisions: Collision[] | null): DropHit | undefined {
  return (collisions?.[0]?.data as { hit?: DropHit } | undefined)?.hit;
}

const ARROW_KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

// D-185：項目を「＋ グループを追加」で離して開いたときは、作ったグループへ入れる項目（itemIds）を持つ
type NameDialog =
  { mode: "add"; itemIds?: number[] } | { mode: "rename"; key: string } | null;

// D-113（利用者の指示）：この画面を開いたときまで何回でも戻せ、戻した分は「やり直す」で進められるよう、
// 下書きを変えるたびに前の下書きを積む。戻した後に新しく変えたら、進める分は捨てる
type DraftHistory = { past: Draft[]; future: Draft[] };
const EMPTY_HISTORY: DraftHistory = { past: [], future: [] };

type Props = {
  listId: number;
  initialState: GroupingState;
  // D-95：SC-07 でチェック済みを表示中に開いたときは true。開いたときの表示で、画面の中でも切り替えられる
  includeChecked: boolean;
  // D-232：SC-07 で見出しの「チェック済みを表示」で出していた繰り返し利用のグループ。ここでは使わず、戻った SC-07 へ渡す
  shownGroupIds: number[];
  // F-35・D-119：共同編集の配信の接続先。設定がなければ null
  realtime: RealtimeConfig | null;
  // D-124：まとめ表示から開いた SC-07 から来たときの、そのまとめ表示のID。戻った SC-07 の「←」で使う
  combinedViewId: number | null;
};

// SC-09 グループ整理（F-19）。分類・順番は下書きで、「←」やブラウザの戻るで画面を離れるときにまとめて保存する（D-59・D-113）。
// 項目の並べ替えもする（D-180）。項目の追加・削除も下書きでする（D-183・D-186、保存は「←」）。チェックはここではしない（D-60）
export function GroupingEditor({
  listId,
  initialState,
  includeChecked,
  shownGroupIds,
  realtime,
  combinedViewId,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const [state, setState] = useState(initialState);
  const [savedDraft, setSavedDraft] = useState(() => draftFrom(initialState));
  const [draft, setDraft] = useState(() => draftFrom(initialState));
  // SC-09（利用者の指示）：開閉は表示だけの状態。分類の保存・破棄確認やSC-07の記録とは分ける（D-59・D-110）。
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [nameDialog, setNameDialog] = useState<NameDialog>(null);
  // SC-09-10：変更があるまま「読み直す」を押したときの破棄の確認
  const [confirmingReload, setConfirmingReload] = useState(false);
  const [history, setHistory] = useState<DraftHistory>(EMPTY_HISTORY);
  // 「元に戻す」「やり直す」の結果を読み上げる（画面には出さない）
  const [historyNotice, setHistoryNotice] = useState("");
  const undoButtonId = useId();
  const redoButtonId = useId();
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  // F-35・D-119：共同編集のリスト（自分がメンバー、またはメンバーがいる）では、ほかのメンバーの変更を
  // 下書きを残したまま取り込む。保存が競合したときも、破棄せずに取り込む
  const collaborative = !state.is_owner || state.member_count > 0;
  // D-236：グループの数の上限は、みんなで共有と自分だけで別々に数える（自分だけは本人の分だけ）。
  // 新しく自分だけにできるのは、共同編集中（メンバーがいる・招待リンクがある）のリストだけ
  const sharedFull =
    draft.groups.filter((group) => !group.isPrivate).length >= MAX_GROUPS;
  const privateFull =
    !state.is_collaborative ||
    draft.groups.filter((group) => group.isPrivate).length >= MAX_GROUPS;
  const groupsFull = sharedFull && privateFull;
  // 保存が競合して、最新を取り込むのを待っているか（取り込めたら案内を出す）
  const mergeAfterConflict = useRef(false);
  const [mergedNotice, setMergedNotice] = useState(false);
  const newGroupCount = useRef(0);
  // D-183：この画面で足した項目（保存前）の仮のID（負の数）→ 名前。所属・順番は下書きに入れる
  const [addedNames, setAddedNames] = useState<ReadonlyMap<number, string>>(
    new Map(),
  );
  const lastAddedId = useRef(0);
  // D-183：項目を足す入力欄を開いている所。グループの key、null は未分類、undefined は開いていない。開くのは1つだけ
  const [addingTo, setAddingTo] = useState<string | null | undefined>(
    undefined,
  );
  // 保存できて SC-07 へ戻るときは、離脱の確認を出さない
  const leaving = useRef(false);
  // D-113：変更したら同じ画面の履歴を1つ足しておく。ブラウザの戻る・スマホのスワイプはまずこの分を戻すので、
  // 画面を離れる前に保存できる
  const historyGuard = useRef(false);
  // 保存できた後に足した履歴を戻すとき。戻り終わったら SC-07 へ移る
  const leaveAfterPop = useRef(false);
  // サーバーとブラウザで同じ値になるIDを渡し、読み上げ用の要素のIDをそろえる
  const dndId = useId();
  const groupGridId = useId();
  // D-58（利用者の指示で変更）：SC-07 の並べ替えと同じく、持ち物のどこをつかんでも動かせる。
  // スマホの持ち物は0.1秒押してから動かす（D-181）。丸は中の持ち物と分けるため、0.3秒押してから動かす（D-98）
  const sensors = useDragSensors(
    keyboardCoordinates,
    isCircleId,
    KEYBOARD_CODES,
    GROUPING_TOUCH_DELAY_MS,
  );
  // D-180：項目を動かしている間の置く位置（すき間）と、置いたときの下書き。置く位置が変わらなければ null
  const [placement, setPlacement] = useState<Placement | null>(null);
  // 置いたとき・キーボードで次の位置を選ぶときに、描き直しを待たずに今の置く位置を読む
  const placementRef = useRef<Placement | null>(null);
  // 動かしている持ち物のID、または丸のID
  const [draggingId, setDraggingId] = useState<UniqueIdentifier | null>(null);
  // D-225（利用者の指示）：動かしている項目の元の場所を詰めた後に保つ、欄ごとの項目の並びの高さ（詰めていなければ null）。
  // dnd-kit は動かし始めに元の項目の位置を測り、浮かぶ名前をそこから出すので、測った後（最初に動かしたとき）に詰める。
  // 詰めて欄が低くなると下の欄が上へずれ、指の下の欄が変わってすき間が行き来するので、離すまで高さを減らさない
  const [heldHeights, setHeldHeights] = useState<Record<string, number> | null>(
    null,
  );
  const originCollapsed = heldHeights !== null;
  // D-112（利用者の指示）：選んだ持ち物。押すだけで選べ、下書きと同じく画面の中だけに持つ
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  // SC-09-13：選んだ持ち物の移し先を選んでいるか
  const [choosingTarget, setChoosingTarget] = useState(false);
  const chooseTargetButtonId = useId();
  // SC-09-11・D-102：このリストのカテゴリーのよく使うグループ。どの読み込みの結果かを key で区別し、
  // 古い結果を表示しない
  const [candidateLoadCount, setCandidateLoadCount] = useState(0);
  const [candidates, setCandidates] = useState<
    ({ key: string } & CandidatesState) | null
  >(null);
  const [savingFavorite, setSavingFavorite] = useState(false);
  // D-95（利用者の指示）：SC-07 と同じ表示で始め、一覧の上で切り替える。画面の中の状態で、保存しない
  const [showChecked, setShowChecked] = useState(includeChecked);
  const [notice, setNotice] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);

  const categoryId = state.category.id;
  const candidateKey = `${categoryId}-${candidateLoadCount}`;
  // 今の読み込みが終わるまでは null（読み込み中）
  const currentCandidates =
    candidates?.key === candidateKey ? candidates : null;

  const dirty = !sameDraft(draft, savedDraft);
  const busy = saving || reloading;
  // F-35・D-119：合図・つなぎ直し・画面に戻ったときに API-29 を読み直して、下書きへ取り込む。
  // 保存中・読み直し中・ドラッグ中は、終わるまで待つ
  const syncNow = useRemoteListSync<GroupingState>({
    listId,
    path: `/lists/${listId}/grouping`,
    realtime,
    enabled: collaborative,
    busy: busy || draggingId !== null,
    onSynced: applyRemoteState,
  });
  // D-95：出さないチェック済みも下書きには残し、今の所属のまま保存する（API-30 は全有効持ち物の所属を受け取る）
  // 切り替えても下書き（所属・丸・名前）は変えないので、隠した後に戻しても動かした所属が残る
  const repeatKeys = new Set(
    draft.groups
      .filter((group) => group.checkMode === "repeat")
      .map((group) => group.key),
  );
  // D-231（利用者が案から選んだ）：SC-07 で繰り返し利用を隠していたら、ここでも同じ状態で始め、
  // 「←」の行の切り替えで変えられる。チェック済みの表示と同じく、切り替えた分は戻った SC-07 にも残る
  // （値は SC-07・SC-20 と同じくこの端末に覚える、D-195）。隠した丸も下書きには残し、所属・順番はそのまま保存する（D-95 と同じ）
  const repeatVisibility = useHiddenRepeatGroups(listId);
  const hidesRepeatGroups = repeatVisibility.hidden && repeatKeys.size > 0;
  const shownGroups = hidesRepeatGroups
    ? draft.groups.filter((group) => !repeatKeys.has(group.key))
    : draft.groups;
  const allGroupsCollapsed =
    shownGroups.length > 0 &&
    shownGroups.every((group) => collapsedGroups.has(group.key));
  // D-180：下書きの全体の順番で並べる。順番にない持ち物（取り込みの途中など）は最後に出す。
  // D-183：足した項目（保存前）も、下書きの順番にある分を同じく並べる
  const itemById = new Map(state.items.map((item) => [item.id, item]));
  for (const id of draft.order) {
    if (isAddedItem(id))
      itemById.set(id, addedItem(id, addedNames.get(id) ?? ""));
  }
  const addedCount = draft.order.filter(isAddedItem).length;
  // D-186：消した項目（保存前）は、出さない・数えない・所属を送らない
  const deletedIds = new Set(draft.deleted);
  const liveItems = state.items.filter((item) => !deletedIds.has(item.id));
  const { individualCount: repeatItemCount, isHidden: isRepeatHidden } =
    repeatItemVisibility(
      liveItems,
      (item) => repeatKeys.has(draft.assignment[item.id] ?? ""),
      repeatVisibility.hidden,
    );
  const inOrder = new Set(draft.order);
  const orderedItems = [
    ...draft.order.flatMap((id) => itemById.get(id) ?? []),
    ...liveItems.filter((item) => !inOrder.has(item.id)),
  ];
  const shownItems = orderedItems.filter(
    (item) => (showChecked || !item.is_checked) && !isRepeatHidden(item),
  );
  // D-232（利用者が案から選んだ）：繰り返し利用のグループの持ち物も、通常と同じく「チェック済みを表示」で隠す・出し、件数に数える
  // （SC-07 の見出しごとの切り替えは、ここには置かない）。↻で隠した分は四角から出せないので数えない。
  const checkedCount = liveItems.filter(
    (item) => item.is_checked && !isRepeatHidden(item),
  ).length;
  // SC-09-2・14：「←」の右の表示の切り替え。それぞれ、切り替えるものがあるときだけ出す
  const hasCollapseSwitch = shownGroups.length > 0;
  const hasCheckedSwitch = checkedCount > 0;
  const hasRepeatToggle = repeatKeys.size > 0 || repeatItemCount > 0;
  // D-231：アイコンと「すべてたたむ」は1行に並べるが、幅359px以下では収まらない（320px で約20px はみ出した）ので、
  // そのときだけ前と同じくアイコンを上、「すべてたたむ」を下に重ねる（D-73）
  const stackOnNarrow =
    (hasRepeatToggle || hasCheckedSwitch) && hasCollapseSwitch;
  const draggingItem = shownItems.find((item) => item.id === draggingId);
  // D-112：持ち物を選んでいる間は、名前の変更・丸の並べ替え・「…」・チェック済み・繰り返し利用の表示の切り替えを止める
  const hasSelection = selectedIds.size > 0;
  // 選んだ持ち物をつかんで動かしているときは、選んだ持ち物をまとめて移す
  const draggingSelection =
    draggingItem !== undefined && selectedIds.has(draggingItem.id);
  // 画面に出している順の、選んだ持ち物
  const selectedItems = shownItems.filter((item) => selectedIds.has(item.id));
  const draggingGroup = draft.groups.find(
    (group) => circleId(group.key) === draggingId,
  );
  // D-227：項目を動かしている間と離した直後は、位置の変わった欄・項目をなめらかに動かす
  useDragMotion(draggingItem !== undefined);

  // D-113：最初に変更したときに、同じURLの履歴を1つ足す（Next.js の履歴の情報は引き継がれる）
  useEffect(() => {
    if (!dirty || historyGuard.current) return;
    historyGuard.current = true;
    window.history.pushState(null, "", window.location.href);
  }, [dirty]);

  // D-113：足した履歴から戻ったとき（ブラウザの戻る・スワイプ、または「←」で保存できた後）
  const onHistoryBack = useEffectEvent(() => {
    if (!historyGuard.current) return;
    historyGuard.current = false;
    if (leaveAfterPop.current || (!dirty && !busy)) {
      // Next.js も同じ popstate で、戻った先（この画面）を描き直す。再読み込み・URL を直接開いたときは
      // この受け取りが Next.js より先に動き、SC-07 への移動が描き直しに取り消されるので、次の順番に回す
      window.setTimeout(backToList, 0);
      return;
    }
    // 保存が終わるまで（失敗したときも）この画面に残るよう、履歴を足し直す
    historyGuard.current = true;
    window.history.pushState(null, "", window.location.href);
    if (!busy) void saveAndLeave();
  });

  useEffect(() => {
    const handlePopState = () => onHistoryBack();
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // 29-04：変更があるまま再読み込み・タブを閉じようとしたら、ブラウザの確認を出す（このときは保存できない、D-113）
  useEffect(() => {
    if (!dirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (leaving.current) return;
      event.preventDefault();
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  // SC-09-1：開いたときに、このリストのカテゴリーのよく使うグループを読む（API-39）。
  // 読めなくても整理は始められ、候補の欄にだけ通信失敗を出す（D-102）
  useEffect(() => {
    let ignore = false;
    clientApi<SavedGroup[]>(`/saved-groups?category_id=${categoryId}`)
      .then((savedGroups) => {
        if (!ignore) setCandidates({ key: candidateKey, savedGroups });
      })
      .catch((failure: unknown) => {
        if (ignore || redirectIfAuthError(failure)) return;
        setCandidates({ key: candidateKey, error: NETWORK_ERROR_MESSAGE });
      });
    return () => {
      ignore = true;
    };
  }, [categoryId, candidateKey, redirectIfAuthError]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // SC-09-5「よく使うグループに保存」：丸の今の名前を、このリストのカテゴリーでその場で保存する（API-40）。
  // 画面を離れるときの下書きの保存は待たない。同じ名前がすでにあれば、既存の候補が返る（D-102）
  async function saveAsFavorite(name: string, checkMode: GroupCheckMode) {
    if (savingFavorite) return;

    setSavingFavorite(true);
    setNotice(null);
    setFavoriteError(null);
    try {
      const saved = await clientApi<SavedGroup>("/saved-groups", {
        method: "POST",
        // D-122：チェックの動きも一緒に覚える
        body: { name, category_id: categoryId, check_mode: checkMode },
      });
      // D-176：「よく使う項目から追加」（SC-08）で覚えた候補は古くなったので捨てる
      forgetSavedCandidates();
      // 新しく保存した候補は、候補のいちばん上に足す（新しく保存した順）。
      // 同じ名前がすでにあれば、新しい設定で上書きされた候補に差し替える（D-122）
      setCandidates((previous) => {
        if (!previous || !("savedGroups" in previous)) return previous;
        const exists = previous.savedGroups.some(
          (savedGroup) => savedGroup.id === saved.id,
        );
        return {
          ...previous,
          savedGroups: exists
            ? previous.savedGroups.map((savedGroup) =>
                savedGroup.id === saved.id ? saved : savedGroup,
              )
            : [saved, ...previous.savedGroups],
        };
      });
      setNotice("保存しました");
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      setFavoriteError(favoriteErrorMessage(failure));
    } finally {
      setSavingFavorite(false);
    }
  }

  // SC-09-12：削除した候補を外す
  function removeCandidate(savedGroupId: number) {
    setCandidates((previous) =>
      previous && "savedGroups" in previous
        ? {
            ...previous,
            savedGroups: previous.savedGroups.filter(
              (savedGroup) => savedGroup.id !== savedGroupId,
            ),
          }
        : previous,
    );
  }

  function itemsIn(key: string | null): PackingListItem[] {
    // D-60：丸の中も、全体の持ち物順をグループごとに絞って表示する。件数も出している持ち物だけ数える（D-95）
    return shownItems.filter(
      (item) => (draft.assignment[item.id] ?? null) === key,
    );
  }

  // D-180：欄に出している項目のID（今の順番）。置く位置の番号はこの中で数える
  function shownIdsIn(key: string | null): number[] {
    return itemsIn(key).map((item) => item.id);
  }

  // 動かす項目。選んだ項目をつかんだときは選んだ項目をまとめて（今の順番のまま）、そうでなければその1件だけ（D-112）
  function movingIdsFor(itemId: number): number[] {
    return selectedIds.has(itemId)
      ? shownItems
          .filter((item) => selectedIds.has(item.id))
          .map((item) => item.id)
      : [itemId];
  }

  // 相手の判定（detectDropArea）から、置く位置を決める。欄の外は null、すき間の上は今のまま（keep）
  function placementFor(
    itemId: number,
    collisions: Collision[] | null,
  ): Placement | null | "keep" {
    const hit = hitOf(collisions);
    // 「＋ グループを追加」の上では、どの欄にもすき間を出さない（D-185）
    if (!hit || "newGroup" in hit) return null;
    if ("keep" in hit) return "keep";
    return placeItems(
      draft,
      movingIdsFor(itemId),
      hit.groupKey,
      shownIdsIn(hit.groupKey),
      hit.index,
    );
  }

  function showPlacement(next: Placement | null) {
    if (samePlacement(next, placementRef.current)) return;
    placementRef.current = next;
    setPlacement(next);
  }

  // D-180：キーボードの矢印キー。項目は、その向きにある次の置ける場所（項目の前・行の最後・たたんだ丸など）へ動かす。
  // 置く位置が今と変わらない場所は飛ばす。丸はほかの丸と並べ替えるので dnd-kit の並べ替え用の計算を使う（D-98）
  function keyboardCoordinates(
    ...[event, args]: Parameters<KeyboardCoordinateGetter>
  ): ReturnType<KeyboardCoordinateGetter> {
    if (isCircleId(args.active))
      return sortableKeyboardCoordinates(event, args);
    if (!ARROW_KEYS.includes(event.code)) return undefined;
    event.preventDefault();
    const rect = args.context.collisionRect;
    if (!rect) return undefined;

    const moving = movingIdsFor(Number(args.active));
    const center = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    const from = dropHitAt(center);
    for (const point of keyboardCandidates(event.code, center)) {
      const hit = dropHitAt(point);
      if (!hit || "keep" in hit) continue;
      // D-185：「＋ グループを追加」も置ける場所の1つにする（今そこにいるときは飛ばす）
      if ("newGroup" in hit) {
        if (from && "newGroup" in from) continue;
        return { x: point.x - rect.width / 2, y: point.y - rect.height / 2 };
      }
      const next = placeItems(
        draft,
        moving,
        hit.groupKey,
        shownIdsIn(hit.groupKey),
        hit.index,
      );
      if (samePlacement(next, placementRef.current)) continue;
      return { x: point.x - rect.width / 2, y: point.y - rect.height / 2 };
    }
    return undefined;
  }

  // F-35・D-119：読み直した最新の内容（API-29）を、下書きを残したまま取り込む。
  // 自分が変えたところは残し、変えていないところは最新に合わせる（rebaseDraft）。
  // 「元に戻す」「やり直す」の履歴にも同じ取り込みを行うので、取り込んだ後も開いたときまで戻せる
  function applyRemoteState(latest: GroupingState) {
    const latestDraft = draftFrom(latest);
    const rebase = (target: Draft) =>
      rebaseDraft(target, savedDraft, latestDraft);
    const merged = rebase(draft);
    setState(latest);
    setSavedDraft(latestDraft);
    setDraft(merged);
    setHistory(rebaseHistory(history, merged, rebase));
    setConflict(false);
    // ほかのメンバーが消した持ち物・グループを、選んだまま・名前の変更中のままにしない。自分が足した項目（D-183）は残る
    const itemIds = new Set(latest.items.map((item) => item.id));
    setSelectedIds((current) => {
      const kept = [...current].filter(
        (id) => itemIds.has(id) || isAddedItem(id),
      );
      return kept.length === current.size ? current : new Set(kept);
    });
    if (
      nameDialog?.mode === "rename" &&
      !merged.groups.some((group) => group.key === nameDialog.key)
    ) {
      setNameDialog(null);
    }
    if (
      typeof addingTo === "string" &&
      !merged.groups.some((group) => group.key === addingTo)
    ) {
      setAddingTo(undefined);
    }
    if (mergeAfterConflict.current) {
      mergeAfterConflict.current = false;
      setMergedNotice(true);
    }
  }

  // D-113：下書きを変える操作（移動・並べ替え・追加・名前の変更・削除）はすべてここを通し、変える前の下書きを積む
  function changeDraft(next: Draft) {
    if (sameDraft(next, draft)) return;
    setError(null);
    setMergedNotice(false);
    setHistory((current) => ({ past: [...current.past, draft], future: [] }));
    setDraft(next);
    setHistoryNotice("");
  }

  // 押せなくなったボタンからカーソルが外れないよう、反対のボタンへ移す
  function focusLater(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }

  // 「元に戻す」：1つ前の下書きに戻す。開いたときの下書きまで戻せる
  function handleUndo() {
    const previous = history.past[history.past.length - 1];
    if (!previous || busy) return;
    setError(null);
    setHistory({
      past: history.past.slice(0, -1),
      future: [draft, ...history.future],
    });
    setDraft(previous);
    setHistoryNotice("1つ前に戻しました");
    if (history.past.length === 1) focusLater(redoButtonId);
  }

  // 「やり直す」：戻した下書きを1つ先へ進める
  function handleRedo() {
    const next = history.future[0];
    if (!next || busy) return;
    setError(null);
    setHistory({
      past: [...history.past, draft],
      future: history.future.slice(1),
    });
    setDraft(next);
    setHistoryNotice("1つ先へ進めました");
    if (history.future.length === 1) focusLater(undoButtonId);
  }

  function toggleCollapsed(key: string) {
    if (busy || draggingId !== null) return;
    // D-183：たたむ丸の入力欄は閉じる（たたんだ丸には出さない）
    if (addingTo === key) setAddingTo(undefined);
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // 未分類は振り分ける持ち物を探す場所なので、まとめてたたむ対象に含めない（SC-09、利用者の指示）。
  function toggleAllCollapsed() {
    if (busy || draggingId !== null) return;
    if (!allGroupsCollapsed && typeof addingTo === "string") {
      setAddingTo(undefined);
    }
    setCollapsedGroups(
      allGroupsCollapsed
        ? new Set()
        : new Set(shownGroups.map((group) => group.key)),
    );
  }

  // D-98：丸を別の丸の位置へ動かして、グループの順番を変える（下書き）。チェックリストの見出しも同じ順になる
  // D-231：隠した丸の位置は動かさず、見えている丸の位置だけを入れ替える（SC-07 で隠しているときと同じ、D-195）
  function moveGroupTo(fromKey: string, toKey: string) {
    if (busy) return;
    const shownKeys = shownGroups.map((group) => group.key);
    const from = shownKeys.indexOf(fromKey);
    const to = shownKeys.indexOf(toKey);
    if (from < 0 || to < 0 || from === to) return;
    const moved = arrayMove(shownGroups, from, to);
    let next = 0;
    changeDraft({
      ...draft,
      groups: draft.groups.map((group) =>
        shownKeys.includes(group.key) ? moved[next++] : group,
      ),
    });
  }

  // SC-09-4・6・D-58：持ち物をドラッグして丸（または未分類）に置いたら移す。D-180：置いた位置に入れる
  function handleDragStart(event: DragStartEvent) {
    setDraggingId(event.active.id);
    showPlacement(null);
  }

  // D-180：動かしている間は、置く位置にすき間を出す（下書きは離すまで変えない）
  function handleDragMove({ active, collisions }: DragMoveEvent) {
    if (isCircleId(active.id)) return;
    if (!originCollapsed) setHeldHeights(chipListHeights());
    const next = placementFor(Number(active.id), collisions);
    if (next !== "keep") showPlacement(next);
  }

  function endDrag() {
    setDraggingId(null);
    setHeldHeights(null);
    showPlacement(null);
  }

  // 丸の外に置いたとき・Escキーでやめたときは移さず、元の所属・順番のままにする（D-58）
  function handleDragEnd(event: DragEndEvent) {
    const shown = placementRef.current;
    endDrag();
    if (!isCircleId(event.active.id) && isTouchTap(event)) {
      // D-112：動かさずに離したときも、押したときと同じく選ぶ・外す
      toggleSelected(Number(event.active.id));
      return;
    }

    if (isCircleId(event.active.id)) {
      const target = event.over?.data.current as DropData | undefined;
      const source = event.active.data.current as DropData | undefined;
      if (source?.groupKey && target?.groupKey) {
        moveGroupTo(source.groupKey, target.groupKey);
      }
      return;
    }
    if (busy) return;
    const itemId = Number(event.active.id);
    // D-185（利用者の指示）：「＋ グループを追加」で離したら、名前を決めて新しいグループを作り、そこへ入れる
    const hit = hitOf(event.collisions);
    if (hit && "newGroup" in hit) {
      if (!groupsFull) {
        setNameDialog({ mode: "add", itemIds: movingIdsFor(itemId) });
      }
      return;
    }
    // 離した位置で決め直す（最後の動きの後にすき間を描き直す前に離したときも、離した位置に置く）
    const found = placementFor(itemId, event.collisions);
    const placed = found === "keep" ? shown : found;
    // 置く位置が今と同じ・欄の外なら何も変えない。選んだ項目は選んだまま残す（D-112）
    if (!placed) return;
    changeDraft(placed.draft);
    // D-112：選んだ項目を置いた後は印を外し、続けて別の項目を選べるようにする
    if (selectedIds.has(itemId)) setSelectedIds(new Set());
    if (placed.groupKey !== null && collapsedGroups.has(placed.groupKey)) {
      focusItemChip(itemId, placed.groupKey);
    }
  }

  // 選んだ持ち物をまとめて動かしているときは、件数も読み上げる（D-112）
  const nameOf = (id: UniqueIdentifier) => {
    if (isCircleId(id)) {
      return `「${draft.groups.find((group) => circleId(group.key) === id)?.name ?? ""}」`;
    }
    const name = shownItems.find((item) => item.id === id)?.name ?? "";
    return selectedIds.has(Number(id)) && selectedIds.size > 1
      ? `${name}など選んだ${selectedIds.size}件`
      : name;
  };
  const labelOf = (data: unknown) => (data as DropData | undefined)?.label;
  const isNewGroup = (data: unknown) =>
    (data as DropData | undefined)?.newGroup === true;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)}を持ち上げました。`,
    onDragOver: ({ active, over }) => {
      if (!over) return undefined;
      if (isNewGroup(over.data.current)) {
        return `${nameOf(active.id)}を「グループを追加」の上に動かしています。置くと、新しいグループの名前を決めて入れます。`;
      }
      return isCircleId(active.id)
        ? `${nameOf(active.id)}を「${labelOf(over.data.current)}」の位置へ動かしています。`
        : `${nameOf(active.id)}を「${labelOf(over.data.current)}」の上に動かしています。`;
    },
    onDragEnd: ({ active, over }) => {
      if (!over) return `${nameOf(active.id)}を移さずに戻しました。`;
      if (isNewGroup(over.data.current)) {
        return `${nameOf(active.id)}を入れる新しいグループの名前を入力してください。`;
      }
      return isCircleId(active.id)
        ? `${nameOf(active.id)}を「${labelOf(over.data.current)}」の位置に置きました。`
        : `${nameOf(active.id)}を「${labelOf(over.data.current)}」へ移しました。`;
    },
    onDragCancel: ({ active }) => `${nameOf(active.id)}の移動をやめました。`,
  };

  // D-112（利用者の指示）：持ち物を押す（キーボードはEnter）と選ぶ・外す。保存中は選べない
  function toggleSelected(itemId: number) {
    if (busy) return;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  // 「選択を解除」：選んだ持ち物を外し、止めていた名前の変更・丸の並べ替えを使えるように戻す
  function clearSelection() {
    setSelectedIds(new Set());
  }

  // SC-09-13：選んだ持ち物を「移し先を選ぶ」からまとめて移す。下書きで、チェックは変えない（D-59・D-60）。
  // D-180（利用者が選んだ）：移し先のグループの最後に、今の順番のまま入れる。
  // 移した後は印を外し、続けて別の持ち物を選べるようにする（利用者の指示）。
  // 1件も所属が変わらなかったとき（同じ丸を選んだ）は、何も変えずに選んだまま残す
  function moveSelectedTo(key: string | null, { focus = false } = {}) {
    const ids = selectedItems.map((item) => item.id);
    if (ids.every((id) => (draft.assignment[id] ?? null) === key)) return;
    const shown = shownIdsIn(key);
    const placed = placeItems(draft, ids, key, shown, shown.length);
    if (!placed) return;
    changeDraft(placed.draft);
    setSelectedIds(new Set());
    // 移し先の一覧から選んだとき・たたんだ丸へ置いたときは、移した持ち物（見えなければ丸）へカーソルを移す
    if (focus || (key !== null && collapsedGroups.has(key))) {
      focusItemChip(ids[0], key);
    }
  }

  // SC-09-13：「移し先を選ぶ」から移すとき。やめたときは選んだまま「移し先を選ぶ」へカーソルを戻す
  function closeTargetDialog() {
    setChoosingTarget(false);
    requestAnimationFrame(() =>
      document.getElementById(chooseTargetButtonId)?.focus(),
    );
  }

  // D-186（利用者の指示）：選んだ項目（画面下の「削除」）を、下書きで消す。
  // 「元に戻す」で戻せるので確かめない（下書きでの消し方は withoutItems）。消した項目はなくなるので、カーソルは「元に戻す」へ移す
  function deleteItems(ids: readonly number[]) {
    if (busy || ids.length === 0) return;
    changeDraft(withoutItems(draft, ids));
    setSelectedIds(new Set());
    setHistoryNotice(
      ids.length === 1
        ? `「${itemById.get(ids[0])?.name ?? ""}」を削除しました`
        : `${ids.length}件を削除しました`,
    );
    focusLater(undoButtonId);
  }

  function addGroup(
    name: string,
    checkMode: GroupCheckMode,
    isPrivate: boolean,
  ) {
    newGroupCount.current += 1;
    const key = `new${newGroupCount.current}`;
    const withGroup: Draft = {
      ...draft,
      groups: [...draft.groups, { key, id: null, name, checkMode, isPrivate }],
    };
    // D-185：項目を「＋ グループを追加」へ動かして開いたときは、作ったグループへその項目を入れる（グループを作るのと同じ1回の変更）。
    // 名前を決めている間にほかのメンバーが消した項目は入れない
    const itemIds = (
      nameDialog?.mode === "add" ? (nameDialog.itemIds ?? []) : []
    ).filter((id) => draft.order.includes(id));
    const placed =
      itemIds.length > 0
        ? placeItems(withGroup, itemIds, key, [], "end")
        : null;
    changeDraft(placed?.draft ?? withGroup);
    setNameDialog(null);
    // D-231：繰り返し利用のグループを隠している間に作った繰り返し利用の丸は、作ってすぐ隠れるので理由を知らせる（SC-07 の D-195 と同じ）
    if (checkMode === "repeat" && repeatVisibility.hidden) {
      setNotice(`「${name}」を作りました。${HIDDEN_REPEAT_NOTE}`);
    }
    if (itemIds.length > 0) {
      // D-112：選んだ項目をまとめて入れたときは、置いた後と同じく印を外す
      if (itemIds.some((id) => selectedIds.has(id))) setSelectedIds(new Set());
      // ダイアログを閉じた後のカーソルを、入れた項目へ戻す
      focusItemChip(itemIds[0], key);
    }
  }

  // D-183・D-229（利用者の指示）：丸・未分類の項目の並びの最後の丸い「＋」と未分類の欄で、その欄の項目の最後に入力欄を開く。
  // たたんだ丸は開いてから出す。スマホでキーボードを出すため、押した操作の中で欄を描いてカーソルを置く（AddItemField）
  function openAddField(key: string | null) {
    if (busy || draggingId !== null) return;
    // すでに開いている欄なら、書いた分を残したままカーソルを戻す
    if (addingTo === key) {
      focusOpenAddField();
      return;
    }
    // 別の欄で書いていた分は、欄外を押したときと同じく足して閉じてから移す
    commitOpenAddField();
    flushSync(() => {
      if (key !== null && collapsedGroups.has(key)) {
        setCollapsedGroups((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
      setAddingTo(key);
    });
  }

  // D-183（利用者が選んだ）：入力欄で確定した項目を、そのグループ（未分類）の最後に下書きで足す。
  // 「←」で戻るときに、グループの変更と一緒に保存する（API-30 の new_items）。足せないときは理由の文を返す
  function addItem(key: string | null, name: string): string | null {
    if (busy) return null;
    // D-186：消した項目（保存前）は、保存のときに消えるので数えない
    if (liveItems.length + addedCount >= MAX_ITEMS_PER_LIST) {
      return ITEM_LIMIT_MESSAGE;
    }
    lastAddedId.current -= 1;
    const id = lastAddedId.current;
    // チェック済みで隠したものも含めて、そのグループの最後の項目の後ろに入れる。なければ全体の最後
    const last = draft.order.findLastIndex(
      (itemId) => (draft.assignment[itemId] ?? null) === key,
    );
    const at = last === -1 ? draft.order.length : last + 1;
    setAddedNames((current) => new Map(current).set(id, name));
    changeDraft({
      ...draft,
      assignment: { ...draft.assignment, [id]: key },
      order: [...draft.order.slice(0, at), id, ...draft.order.slice(at)],
    });
    return null;
  }

  // SC-09-5：名前とチェックの動き（D-122）を下書きで変える
  function editGroup(
    key: string,
    name: string,
    checkMode: GroupCheckMode,
    isPrivate: boolean,
  ) {
    // D-231：隠している間に繰り返し利用にした丸は、すぐ隠れるので理由を知らせる（SC-07 の D-194・D-195 と同じ文）
    const becameHiddenRepeat =
      checkMode === "repeat" &&
      repeatVisibility.hidden &&
      draft.groups.find((group) => group.key === key)?.checkMode !== "repeat";
    changeDraft({
      ...draft,
      groups: draft.groups.map((group) =>
        group.key === key ? { ...group, name, checkMode, isPrivate } : group,
      ),
    });
    setNameDialog(null);
    if (becameHiddenRepeat) {
      setNotice(`「${name}」を繰り返し利用にしました。${HIDDEN_REPEAT_NOTE}`);
    }
  }

  // SC-09-5「削除」：SC-07 と同じく中の項目ごと消す（D-186、利用者の指示）。
  // 隠れているチェック済みと、この画面で足した項目も含める。下書きなので「元に戻す」で戻せ、確かめない
  function deleteGroup(key: string) {
    if (busy) return;
    const name = draft.groups.find((group) => group.key === key)?.name ?? "";
    const itemIds = Object.entries(draft.assignment)
      .filter(([, groupKeyValue]) => groupKeyValue === key)
      .map(([itemId]) => Number(itemId));
    if (addingTo === key) setAddingTo(undefined);
    setCollapsedGroups((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    changeDraft(
      withoutItems(
        {
          ...draft,
          groups: draft.groups.filter((group) => group.key !== key),
        },
        itemIds,
      ),
    );
    setHistoryNotice(
      itemIds.length === 0
        ? `「${name}」を削除しました`
        : `「${name}」と中の項目（${itemIds.length}件）を削除しました`,
    );
    // 消した丸の「…」はなくなるので、カーソルは「元に戻す」へ移す
    focusLater(undoButtonId);
  }

  function backToList() {
    leaving.current = true;
    // D-94（利用者の指示）：戻った SC-07 は、この画面で最後に選んだ表示で始める。
    // D-146：来た SC-07 と同じ表示なら、ブラウザの戻ると同じく手元の画面をすぐ出して読み直す（保存した整理はそこで届く）
    goBackTo(
      router,
      listPagePath(`/lists/${listId}`, {
        showChecked,
        shownGroupIds,
        combinedViewId,
      }),
      "replace",
    );
  }

  // 足した履歴が残っていれば先に戻し（戻り終わったら SC-07 へ）、なければそのまま SC-07 へ移る。
  // 足した履歴を残したまま移ると、SC-07 からブラウザで戻ったときに古いこの画面が開くため
  function leaveToList() {
    if (historyGuard.current) {
      leaveAfterPop.current = true;
      window.history.back();
      return;
    }
    backToList();
  }

  // SC-09-9「←」（D-113、利用者の指示）：変更があれば保存してから戻る。ブラウザの戻る・スワイプも同じ
  function handleBack() {
    if (busy) return;
    void saveAndLeave();
  }

  // SC-09-1・10：最新の分類を読み直す（API-29）。下書きは捨てる
  async function reload() {
    setReloading(true);
    setError(null);
    try {
      const latest = await clientApi<GroupingState>(
        `/lists/${listId}/grouping`,
      );
      setState(latest);
      const fresh = draftFrom(latest);
      setSavedDraft(fresh);
      setDraft(fresh);
      // 読み直した内容が新しい出発点になるので、戻す・進める分は捨てる（D-113）
      setHistory(EMPTY_HISTORY);
      setDraggingId(null);
      setConflict(false);
      // 読み直した持ち物と合わないので、選んでいた持ち物は外す（D-112）
      setSelectedIds(new Set());
      setChoosingTarget(false);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        router.refresh();
        return;
      }
      setError(NETWORK_ERROR_MESSAGE);
    } finally {
      setReloading(false);
    }
  }

  function handleReload() {
    if (busy) return;
    if (dirty) {
      setConfirmingReload(true);
      return;
    }
    void reload();
  }

  // SC-09-9（D-113）：構成・順番・所属をまとめて保存し（API-30）、成功したら SC-07 へ戻る。
  // 失敗したら戻らずに理由を出し、下書きを残す。もう一度「←」で送り直せる
  async function saveAndLeave() {
    // 何も変えていなければ保存せずに戻る（revision・更新日時は変わらない、28-05）
    if (!dirty) {
      leaveToList();
      return;
    }

    setSaving(true);
    setError(null);
    setConflict(false);
    setMergedNotice(false);
    try {
      const saved = await clientApi<GroupingSaveResult>(
        `/lists/${listId}/grouping`,
        {
          method: "PUT",
          body: {
            base_revision: state.grouping_revision,
            groups: draft.groups.map(
              ({ key, id, name, checkMode, isPrivate }) => ({
                key,
                id,
                name,
                check_mode: checkMode,
                is_private: isPrivate,
              }),
            ),
            // D-186：消した項目は所属・順番に入れず、deleted_item_ids で送る
            assignments: liveItems.map((item) => ({
              item_id: item.id,
              group_key: draft.assignment[item.id] ?? null,
            })),
            ...(draft.deleted.length > 0 && {
              deleted_item_ids: draft.deleted,
            }),
            // D-183：足した項目は、仮のIDの代わりに key で送る（所属は group_key、位置は item_ids の中の key）
            ...(addedCount > 0 && {
              new_items: orderedItems
                .filter((item) => isAddedItem(item.id))
                .map((item) => ({
                  key: addedItemKey(item.id),
                  name: item.name,
                  group_key: draft.assignment[item.id] ?? null,
                })),
            }),
            // D-180：項目の全体の順番（全有効持ち物。隠したチェック済みも入れる）
            item_ids: orderedItems.map((item) =>
              isAddedItem(item.id) ? addedItemKey(item.id) : item.id,
            ),
          },
        },
      );
      // D-148：次にこの画面を使い回して開いたときに、保存した分類から始める
      rememberGrouping(listId, saved);
      // 移動が終わるまで保存中のままにして、二重に保存しない（28-02）
      leaveToList();
    } catch (failure) {
      setSaving(false);
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        router.refresh();
        return;
      }
      if (!(failure instanceof ApiError)) {
        setError(NETWORK_ERROR_MESSAGE);
      } else if (failure.code === "grouping_conflict" && collaborative) {
        // F-35・D-119：共同編集では、ほかのメンバーが同時に変えることがあるので、下書きを捨てずに
        // 最新を取り込む。自動では送り直さず、内容を確かめてからもう一度「←」で保存してもらう
        mergeAfterConflict.current = true;
        syncNow();
      } else if (failure.code === "grouping_conflict") {
        // 上書きせず、破棄を確かめてから読み直してもらう（D-59）
        setConflict(true);
      } else if (failure.code === "validation_error") {
        // 422 は下書きを残し、最初の1文を出す（SC-09-9）
        setError(Object.values(failure.errors).flat()[0] ?? failure.message);
      } else if (itemAdditionLimitMessage(failure)) {
        // D-97・D-183：足した項目で安全上限・1時間の件数を超えたときも、下書きを残して理由を出す
        setError(itemAdditionLimitMessage(failure));
      } else {
        setError(NETWORK_ERROR_MESSAGE);
      }
      // ブラウザの戻るで下の方から保存したときも、「←」の下に出した理由が見えるようにする
      window.scrollTo(0, 0);
    }
  }

  // D-236：同名は、みんなで共有どうし・自分だけどうしで確かめる
  const otherNames = (exceptKey: string | null, isPrivate: boolean) =>
    draft.groups
      .filter(
        (group) => group.key !== exceptKey && group.isPrivate === isPrivate,
      )
      .map((group) => group.name);
  const renaming =
    nameDialog?.mode === "rename"
      ? draft.groups.find((group) => group.key === nameDialog.key)
      : undefined;
  const unclassified = itemsIn(null);
  // D-180：この欄に出すすき間（置く位置と、大きさを合わせる名前）。
  // D-225：元の場所を詰めた後、置く位置が今と同じ・欄の外のときは、元の場所にすき間を出す（離せば戻る所。SC-07 と同じ）
  const gapIn = (key: string | null): ChipGap | null => {
    if (!draggingItem) return null;
    if (placement) {
      return placement.groupKey === key
        ? { index: placement.index, label: draggingItem.name }
        : null;
    }
    const origin = originCollapsed
      ? shownIdsIn(key).indexOf(draggingItem.id)
      : -1;
    return origin >= 0 ? { index: origin, label: draggingItem.name } : null;
  };
  // D-113：一度でも下書きを変えたら「元に戻す」「やり直す」を出す。持ち物を選んでいる間は選んだ操作を出す
  const showHistory =
    !hasSelection && (history.past.length > 0 || history.future.length > 0);
  // 画面下は、選んでいる間・「元に戻す」「やり直す」・よく使うグループの保存結果があるときだけ出す（利用者の指示）
  const footerVisible =
    hasSelection || showHistory || notice !== null || favoriteError !== null;

  return (
    <>
      {/* 画面下の表示に、最後の持ち物が隠れないよう余白をとる */}
      {/* D-180：項目を動かしている間は、すき間を出して並びが変わっても Chrome が画面をずらさないよう、
          scroll anchoring の基準にしない（SC-07 と同じ。ずらすと指の下の欄が変わり、すき間が行き来する） */}
      <div
        className={`flex flex-col gap-4 ${footerVisible ? "pb-40" : "pb-8"} ${draggingItem ? "[overflow-anchor:none]" : ""}`}
      >
        {/* SC-09-2・14（D-73、利用者の指示）：「←」と同じ行の右に、表示の切り替えをまとめる。
            D-231（利用者が案から選んだ）：繰り返し利用のグループ・チェック済みの表示は SC-07 と同じアイコン（D-139・D-195）にして
            左に並べ、「すべてたたむ」は文字とスイッチのまま右端に置く。幅359px以下だけ上下に重ねる（stackOnNarrow）。
            行の高さは「←」の丸に固定し、切り替えのまとまりの中央を「←」の中央にそろえる（重ねてはみ出す分は上下へ均等に出す）。
            D-154（利用者の指示）：この行はスクロールしても画面の上に残す。上に残ったときに、重ねた切り替えの押せる範囲
            （44px ずつ、「←」の中央から上下へ）が行の外の一覧にかからないよう、重ねるときは行の上下の余白をその分（22px）とる。
            今までの位置は負の余白で変えない。見出しの文字は、切り替えで幅がないので行に出さない。
            D-162：「←」の丸を44pxにしたので、行は60px（重ねるときは88px）にする */}
        <PinnedTopRow
          className={`-mt-2 -mb-1 h-[60px] items-center py-2 ${stackOnNarrow ? "max-[359px]:-mt-[22px] max-[359px]:-mb-[18px] max-[359px]:h-[88px] max-[359px]:py-[22px]" : ""}`}
          back={
            <button
              type="button"
              aria-label="戻る"
              onClick={handleBack}
              // 共通2の「←」（BackLink）と同じ白い丸にする。押せる範囲は44px四方（D-73）
              className="group shrink-0 back-button tap-target"
            >
              <BackArrow />
            </button>
          }
          end={
            (hasRepeatToggle || hasCheckedSwitch || hasCollapseSwitch) && (
              // 重ねたときの下の切り替えの押せる範囲は見出しの上の余白まで届くので、見出しより前面に出す
              <div
                className={`relative z-10 flex min-w-0 items-center ${stackOnNarrow ? "max-[359px]:flex-col max-[359px]:items-end" : ""}`}
              >
                {/* D-112：持ち物を選んでいる間は、選ぶ対象が変わらないよう押せなくする（出したままにして並びを動かさない）。
                    重ねるときは、アイコンを下の「すべてたたむ」寄せにして間を8pxに詰め、押せる範囲（44px）は上へ広げる */}
                <div className="flex items-center">
                  {hasRepeatToggle && (
                    <RepeatGroupsToggle
                      shown={!repeatVisibility.hidden}
                      groupCount={repeatKeys.size}
                      itemCount={repeatItemCount}
                      disabled={busy || draggingId !== null || hasSelection}
                      className={`shrink-0 ${stackOnNarrow ? NARROW_UPPER : ""}`}
                      onToggle={() =>
                        repeatVisibility.setHidden(!repeatVisibility.hidden)
                      }
                    />
                  )}
                  {hasCheckedSwitch && (
                    <ShowCheckedToggle
                      on={showChecked}
                      count={checkedCount}
                      disabled={busy || draggingId !== null || hasSelection}
                      className={`shrink-0 ${stackOnNarrow ? NARROW_UPPER : ""}`}
                      onToggle={() => setShowChecked((current) => !current)}
                    />
                  )}
                </div>
                {hasCollapseSwitch && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={allGroupsCollapsed}
                    aria-controls={groupGridId}
                    onClick={toggleAllCollapsed}
                    disabled={busy || draggingId !== null}
                    // 重ねるときは上のアイコン寄せにし、押せる範囲（44px）は下へ広げる（D-73）
                    className={`group ml-3 flex min-h-11 shrink-0 items-center gap-2 rounded-lg text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${stackOnNarrow ? "max-[359px]:ml-0 max-[359px]:items-start max-[359px]:pt-1" : ""}`}
                  >
                    <span>すべてたたむ</span>
                    <SwitchIndicator on={allGroupsCollapsed} size="sm" />
                  </button>
                )}
              </div>
            )
          }
        />
        {/* SC-07と同じく、戻るボタンの下に見出しを左寄せで置く（D-73、利用者の指示）。 */}
        <h1 className="text-2xl font-medium">項目を整理</h1>
        {conflict && (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-danger">
              {CONFLICT_MESSAGE}
            </p>
            <button
              type="button"
              onClick={handleReload}
              disabled={busy}
              className="self-start btn-outline btn-sm"
            >
              読み直す
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        {mergedNotice && (
          <p role="status" className="text-brand-deep">
            {MERGED_MESSAGE}
          </p>
        )}

        {/* SC-09-4・6・D-58：持ち物を丸か未分類の欄へドラッグして移す。丸の外に置いたら移さない */}
        <DndContext
          id={dndId}
          sensors={sensors}
          collisionDetection={detectDropArea}
          measuring={DRAG_MEASURING}
          accessibility={{ announcements, screenReaderInstructions }}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
          onDragCancel={endDrag}
        >
          {/* SC-09-4：丸のグループ。スマホは1列、幅がある画面は同じ幅の2列で並べる（D-73）。位置は保存しない。
              D-98：丸を長押しして動かすと、グループの順番を変えられる */}
          <SortableContext
            items={shownGroups.map((group) => circleId(group.key))}
            strategy={rectSortingStrategy}
          >
            <div
              id={groupGridId}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              {shownGroups.map((group) => (
                <GroupCircle
                  key={group.key}
                  dropKey={group.key}
                  name={group.name}
                  checkMode={group.checkMode}
                  isPrivate={group.isPrivate}
                  items={itemsIn(group.key)}
                  collapsed={collapsedGroups.has(group.key)}
                  onToggleCollapsed={() => toggleCollapsed(group.key)}
                  disabled={busy}
                  onRename={() =>
                    setNameDialog({ mode: "rename", key: group.key })
                  }
                  favoriteDisabled={savingFavorite}
                  onSaveAsFavorite={() =>
                    void saveAsFavorite(group.name, group.checkMode)
                  }
                  onDelete={() => deleteGroup(group.key)}
                  selection={selectedIds}
                  onSelectItem={toggleSelected}
                  gap={gapIn(group.key)}
                  heldHeight={heldHeights?.[group.key] ?? null}
                  onAddItem={() => openAddField(group.key)}
                  adder={
                    addingTo === group.key && (
                      <AddItemField
                        target={group.name}
                        onAdd={(name) => addItem(group.key, name)}
                        onClose={() => setAddingTo(undefined)}
                      />
                    )
                  }
                />
              ))}
              {/* SC-09-3（利用者の指示）：作ったグループが出る場所の近くで追加できるよう、並びの最後に置く。
                  20件のときは押せない。D-185：項目をここで離すと、名前を決めて作ったグループへ入れる */}
              <NewGroupButton
                onClick={() => setNameDialog({ mode: "add" })}
                disabled={busy || groupsFull}
              />
            </div>
          </SortableContext>

          {/* SC-09-6：未分類の欄。D-183（利用者の指示）：欄を押すと、項目の最後に入力欄を開く */}
          <UnclassifiedArea
            items={unclassified}
            disabled={busy}
            selection={selectedIds}
            onSelectItem={toggleSelected}
            gap={gapIn(null)}
            heldHeight={heldHeights?.[""] ?? null}
            adding={addingTo !== undefined}
            onAddItem={() => openAddField(null)}
            adder={
              addingTo === null && (
                <AddItemField
                  target="未分類"
                  onAdd={(name) => addItem(null, name)}
                  onClose={() => setAddingTo(undefined)}
                />
              )
            }
          />

          {/* グループは枠そのものを動かし、持ち物だけ名前を重ねて表示する（SC-09-8、利用者の指示）。 */}
          {!draggingGroup && (
            <DragOverlay>
              {draggingItem ? (
                // 件数を添えても名前が折り返さないよう、元の持ち物の幅より広がってよい（画面の幅まで）。
                // 角の丸みは持ち物と同じく一定にし、画面の幅で折り返す長い名前も枠の中に収める。
                // D-224（利用者の指示）：枠は緑にせず、ふだんの項目と同じ色にして影だけで浮かせる（SC-07 の動かしている行と同じ）
                <span className="flex w-max max-w-[calc(100vw-2.5rem)] cursor-grabbing items-center gap-2 rounded-3xl border border-line-strong bg-background px-4 py-2 shadow-md">
                  <span className="min-w-0 wrap-break-word">
                    {draggingItem.name}
                  </span>
                  {/* D-112：選んだ持ち物をまとめて動かすときは、何件動くかを添える */}
                  {draggingSelection && selectedIds.size > 1 && (
                    <span className="shrink-0 rounded-full bg-brand px-2 text-sm text-white">
                      {selectedIds.size}件
                    </span>
                  )}
                </span>
              ) : null}
            </DragOverlay>
          )}
        </DndContext>
      </div>

      {/* SC-09-15（D-113、利用者の指示）：「キャンセル」「保存」は置かず、必要なときだけ画面下に出す */}
      {footerVisible && (
        <div className="fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 border-t border-line bg-background sm:border-x">
          <div className="flex flex-col gap-2 px-5 py-3">
            {/* SC-09-5：よく使うグループに保存した結果 */}
            {notice && (
              <p role="status" className="text-sm">
                {notice}
              </p>
            )}
            {favoriteError && (
              <p role="alert" className="text-sm text-danger">
                {favoriteError}
              </p>
            )}
            {/* SC-09-15・D-112：持ち物を選んでいる間だけ、選んだ件数と「選択を解除」「移し先を選ぶ」を出す。
              ふだんはドラッグで移し、ドラッグしづらいときは「移し先を選ぶ」から移せる（利用者の指示）。
              たたんだ丸の中で選んだ持ち物も数える */}
            {hasSelection && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p role="status">{selectedIds.size}件選択中</p>
                <div className="ml-auto flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={busy}
                    className="btn-outline btn-sm tap-target"
                  >
                    選択を解除
                  </button>
                  <button
                    id={chooseTargetButtonId}
                    type="button"
                    onClick={() => setChoosingTarget(true)}
                    disabled={busy}
                    className="btn-outline btn-sm tap-target"
                  >
                    移し先を選ぶ
                  </button>
                  {/* D-186（利用者の指示）：選んだ項目をまとめて消す（下書き。「元に戻す」で戻せるので確かめない） */}
                  <button
                    type="button"
                    onClick={() =>
                      deleteItems(selectedItems.map((item) => item.id))
                    }
                    disabled={busy}
                    className="btn-danger btn-sm tap-target gap-1.5"
                  >
                    <Icon name="trash" className="size-4" />
                    削除
                  </button>
                </div>
              </div>
            )}
            {/* D-113（利用者の指示）：開いたときまで1つずつ戻せ、戻した分は進められる。何をしたかの文は出さない */}
            {showHistory && (
              <div className="flex items-center justify-end gap-2">
                <p role="status" className="sr-only">
                  {historyNotice}
                </p>
                <button
                  id={undoButtonId}
                  type="button"
                  onClick={handleUndo}
                  disabled={busy || history.past.length === 0}
                  className="btn-outline btn-sm tap-target gap-1.5"
                >
                  <Icon name="undo" className="size-4" />
                  元に戻す
                </button>
                <button
                  id={redoButtonId}
                  type="button"
                  onClick={handleRedo}
                  disabled={busy || history.future.length === 0}
                  className="btn-outline btn-sm tap-target gap-1.5"
                >
                  やり直す
                  <Icon name="redo" className="size-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {nameDialog?.mode === "add" && (
        <GroupNameDialog
          title="グループを追加"
          submitLabel="追加"
          initialName=""
          initialCheckMode="normal"
          // D-236：共同編集中のリストだけ選べる。はじめはみんなで共有（上限に達していれば自分だけ）
          privacy={
            state.is_collaborative
              ? { initial: sharedFull, sharedFull, privateFull }
              : undefined
          }
          otherNames={(isPrivate) => otherNames(null, isPrivate)}
          description={newGroupDescription(nameDialog.itemIds ?? [], itemById)}
          onSubmit={addGroup}
          onCancel={() => setNameDialog(null)}
        >
          {/* SC-09-11：押すと、名前を入力して確定したときと同じく丸を下書きに足す（D-102） */}
          {(isPrivate) => (
            <SavedGroupCandidates
              candidates={currentCandidates}
              takenNames={otherNames(null, isPrivate)}
              full={isPrivate ? privateFull : sharedFull}
              onPick={(name, checkMode) => addGroup(name, checkMode, isPrivate)}
              onRemoved={removeCandidate}
              onRetry={() => setCandidateLoadCount((count) => count + 1)}
            />
          )}
        </GroupNameDialog>
      )}
      {/* SC-09-13・D-112：選んだ持ち物の移し先。全部が同じ所属のときだけ、そこを「今ここ」にする */}
      {choosingTarget && selectedItems.length > 0 && (
        <MoveItemDialog
          title={
            selectedItems.length === 1
              ? `「${selectedItems[0].name}」の移し先`
              : `選んだ項目（${selectedItems.length}件）の移し先`
          }
          currentKey={sharedKeyOf(selectedItems, draft.assignment)}
          // D-231：隠している繰り返し利用の丸には移さない（移した項目が見えなくなるため）
          targets={[
            ...shownGroups.map((group) => ({
              key: group.key,
              name: group.name,
            })),
            { key: null, name: "未分類" },
          ]}
          onMove={(key) => {
            setChoosingTarget(false);
            moveSelectedTo(key, { focus: true });
          }}
          onCancel={closeTargetDialog}
        />
      )}
      {renaming && (
        <GroupNameDialog
          // D-122：名前のほかにチェックの動きも変えられるので、「名前を変更」から「グループを編集」にした
          title="グループを編集"
          submitLabel="変更"
          initialName={renaming.name}
          initialCheckMode={renaming.checkMode}
          // D-236：共同編集を終えた後も、自分だけのグループはみんなで共有に戻せるよう欄を出す。
          // 今の設定の側は上限に関係なく選べる
          privacy={
            state.is_collaborative || renaming.isPrivate
              ? {
                  initial: renaming.isPrivate,
                  sharedFull: !renaming.isPrivate ? false : sharedFull,
                  privateFull: renaming.isPrivate ? false : privateFull,
                }
              : undefined
          }
          otherNames={(isPrivate) => otherNames(renaming.key, isPrivate)}
          onSubmit={(name, checkMode, isPrivate) =>
            editGroup(renaming.key, name, checkMode, isPrivate)
          }
          onCancel={() => setNameDialog(null)}
        />
      )}

      {/* SC-09-10：変更があるまま読み直すと下書きが消えるので確かめる（戻るときは保存する、D-113） */}
      <ConfirmDialog
        open={confirmingReload}
        title="変更の破棄"
        message="変更を破棄しますか？"
        caution="※ 保存していない変更は失われます。"
        confirmLabel="破棄する"
        cancelLabel="キャンセル"
        destructive
        onConfirm={() => {
          setConfirmingReload(false);
          void reload();
        }}
        onCancel={() => setConfirmingReload(false)}
      />
    </>
  );
}

// 移し先の枠の見た目。ドラッグで上にいるときは、色だけでなく枠を太くして示す。
// D-98（利用者の指示）：「ここに移します」の文は出さず、枠の強調だけにする。
// D-224（利用者が案から選んだ）：中にすき間を出して入る場所が分かる欄（開いた丸・未分類）は強調しない。
// 強調するのは、すき間を出せないたたんだ丸と「＋ グループを追加」（D-185）だけ
function dropAreaBorder(isOver: boolean, idle: string): string {
  if (isOver)
    return "border-brand-deep outline-2 outline-offset-2 outline-brand-deep";
  return idle;
}

type GroupCircleProps = {
  // ドラッグで置いたときの移し先
  dropKey: string;
  name: string;
  // D-122：繰り返し利用のグループには印を付ける
  checkMode: GroupCheckMode;
  // D-236：「自分だけ」のグループには、名前の後ろに鍵の印を付ける（SC-07 の見出しと同じ）
  isPrivate: boolean;
  items: PackingListItem[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  disabled: boolean;
  // よく使うグループの保存中は押せない（D-102）
  favoriteDisabled: boolean;
  onRename: () => void;
  onSaveAsFavorite: () => void;
  onDelete: () => void;
  // D-112：選んだ持ち物のID
  selection: ReadonlySet<number>;
  // 中の持ち物を押したとき（選ぶ・外す）
  onSelectItem: (itemId: number) => void;
  // D-180：項目を動かしている間の、置く位置のすき間
  gap: ChipGap | null;
  // D-225：動かしている項目の元の場所を詰めた後に保つ、項目の並びの高さ（詰めていなければ null）
  heldHeight: number | null;
  // D-229：項目の並びの最後の丸い「＋」を押したとき（中の項目の最後に入力欄を開く）
  onAddItem: () => void;
  // D-183：開いた入力欄（開いていなければ出さない）
  adder: ReactNode;
};

// SC-09-4・5：丸の中にグループ名と件数、中の持ち物。ドラッグして丸の上で離すと移す（D-58）。
// 丸自体も長押しして動かし、グループの順番を変えられる（D-98）
function GroupCircle({
  dropKey,
  name,
  checkMode,
  isPrivate,
  items,
  collapsed,
  onToggleCollapsed,
  disabled,
  favoriteDisabled,
  onRename,
  onSaveAsFavorite,
  onDelete,
  selection,
  onSelectItem,
  gap,
  heldHeight,
  onAddItem,
  adder,
}: GroupCircleProps) {
  const contentId = useId();
  // D-112（利用者の指示）：持ち物を選んでいる間だけ、丸の並べ替え・名前の変更・「…」を止める（押し間違えないように）。
  // 「選択を解除」・移した後は、また使える
  const selecting = selection.size > 0;
  const menuContainer = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useDismiss(menuContainer, menuOpen, () => setMenuOpen(false));
  const dropData: DropData = { groupKey: dropKey, label: name };
  // 丸は、持ち物を置く場所であり、自分も並べ替えられる
  const {
    active,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({
    id: circleId(dropKey),
    data: dropData,
    // 持ち物を選んでいる間も、選んだ持ち物を置く場所としては使う（D-112）
    disabled: { draggable: disabled || selecting, droppable: disabled },
    attributes: { role: "group", roleDescription: "並べ替えできるグループ" },
  });
  // 丸そのものを持ち手にする。キーボードは丸にカーソルがあるときだけ持ち上げ、
  // 中の持ち物・「…」のキー操作はそれぞれに使う
  const setCircleRef = useCallback(
    (node: HTMLElement | null) => {
      setNodeRef(node);
      setActivatorNodeRef(node);
    },
    [setNodeRef, setActivatorNodeRef],
  );

  function choose(action: () => void) {
    setMenuOpen(false);
    action();
  }

  return (
    <section
      ref={setCircleRef}
      // 持ち物を選んでいる間は並べ替えの読み上げ（押せない状態）を付けない。たたんだ丸へ移したときに
      // カーソルを戻せるよう、カーソルだけは置けるようにする（focusItemChip）
      {...(selecting ? { tabIndex: -1 } : attributes)}
      {...listeners}
      aria-label={name}
      data-group-key={dropKey}
      {...{ [DROP_KEY_ATTR]: dropKey, [MOTION_ATTR]: `area:${dropKey}` }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex min-w-0 touch-manipulation flex-col gap-2 rounded-2xl border-2 bg-white px-4 py-3 select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${dropAreaBorder(
        collapsed && isOver && isItemDrag(active),
        "border-brand",
      )} ${collapsed ? "self-start" : ""} ${isDragging ? "relative z-10 cursor-grabbing shadow-md" : selecting ? "" : "cursor-grab"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 font-bold wrap-break-word text-brand-deep">
          {/* D-109・D-122：名前を押すと「グループを編集」（名前とチェックの動き）を開く。
              短く押したときだけ開き、長押し（0.3秒）して動かしたときは丸の並べ替えにする */}
          <button
            type="button"
            onClick={onRename}
            disabled={disabled || selecting}
            className="text-left font-bold wrap-break-word disabled:opacity-50"
          >
            {name}
            {/* D-236：名前の最後の文字に続けて置き、折り返しても名前から離さない */}
            {isPrivate && (
              <Icon
                name="lock"
                className="ml-1 inline-block size-4 -translate-y-px align-middle text-muted"
              />
            )}
            {isPrivate && <span className="sr-only">（自分だけ）</span>}
            <span className="sr-only">（名前・グループの種類を変更）</span>
          </button>
          {/* 件数はSC-07の見出しと同じ控えめな14pxにし、名前と見分けやすくする（D-73、利用者の指示） */}
          <span className="inline-block text-sm font-normal whitespace-nowrap text-muted">
            （{items.length}件）
          </span>
          {/* D-122：繰り返し利用のグループに印を付ける。設定は名前を押して開く「グループを編集」で変える */}
          {checkMode === "repeat" && (
            <>
              {/* 行の途中では件数との間を空け、次の行へ折り返したときは左端にそろえる */}{" "}
              <span className="inline-block align-middle">
                <RepeatBadge />
              </span>
            </>
          )}
        </h2>
        {/* 押せる範囲（44px）は保ったまま上下を余白に重ね、名前と持ち物の間を詰める（D-73、利用者の指示） */}
        <div data-no-drag className="-my-2 -mr-2 flex shrink-0 items-center">
          <div ref={menuContainer} className="relative shrink-0">
            <button
              type="button"
              aria-label={`${name}の操作`}
              aria-expanded={menuOpen}
              disabled={disabled || selecting}
              // D-183：入力欄を開いたまま押しても届くよう、押し始めはカーソルを動かさず、書いた分を足してから開く（keepAddFieldProps）
              {...keepAddFieldProps}
              onClick={() => {
                commitOpenAddField();
                setMenuOpen((open) => !open);
              }}
              // 指で押しやすいよう、押せる範囲を44px四方以上にする。丸の見出しが高くなりすぎないよう、上と右の余白に重ねる
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-brand-deep press disabled:opacity-50"
            >
              …
            </button>
            {menuOpen && (
              // D-109：名前の変更は名前を押して行うので、ここには置かない
              <ul className="absolute right-0 z-10 mt-1 w-64 menu py-1">
                <li>
                  {/* SC-09-5・D-102：名前だけを、その場で保存する（下書きの保存は待たない） */}
                  <button
                    type="button"
                    onClick={() => choose(onSaveAsFavorite)}
                    disabled={favoriteDisabled}
                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left press disabled:opacity-50"
                  >
                    <Icon name="save" className="size-5 text-muted" />
                    <span>よく使うグループに保存</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => choose(onDelete)}
                    className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-danger press"
                  >
                    <Icon name="trash" />
                    <span>削除</span>
                  </button>
                </li>
              </ul>
            )}
          </div>
          {/* SC-07と同じ位置で開閉できるよう、矢印は一番右に置く（D-110、利用者の指示）。 */}
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-controls={contentId}
            aria-label={collapsed ? `${name}を開く` : `${name}をたたむ`}
            onClick={onToggleCollapsed}
            disabled={disabled || active !== null}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-brand press-soft hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
          >
            <Icon
              name="chevron"
              className={`size-5 transition-transform duration-200 motion-reduce:transition-none ${collapsed ? "-rotate-90" : ""}`}
            />
          </button>
        </div>
      </div>
      {/* D-229（利用者の指示）：どのグループに足すかが分かるよう、中の項目の並びの最後にいつも丸い「＋」を出す（中が空でも）。
          押すと、その下が入力欄になる。「…」の「項目を追加」（D-183）はやめた */}
      <div id={contentId} hidden={collapsed}>
        {!collapsed && (
          <ItemChips
            items={items}
            disabled={disabled}
            selection={selection}
            onSelect={onSelectItem}
            gap={gap}
            heldHeight={heldHeight}
            adder={adder}
            addButton={
              !adder && (
                <AddItemButton
                  onClick={onAddItem}
                  disabled={disabled}
                  label={`${name}に項目を追加`}
                />
              )
            }
          />
        )}
      </div>
    </section>
  );
}

// D-185：「＋ 項目を追加」へ動かして開いた「グループを追加」で、何を入れるかの文。入れる項目がなければ出さない
function newGroupDescription(
  itemIds: readonly number[],
  itemById: ReadonlyMap<number, PackingListItem>,
): string | undefined {
  if (itemIds.length === 0) return undefined;
  if (itemIds.length > 1) {
    return `選んだ${itemIds.length}件を、このグループに入れます。`;
  }
  return `「${itemById.get(itemIds[0])?.name ?? ""}」を、このグループに入れます。`;
}

// SC-09-3「＋ グループを追加」。D-185（利用者の指示）：項目をここへ動かして離すと、名前を決めて作ったグループへ入れる。
// 項目を上に動かしている間は、丸・未分類と同じく枠を強調する（すき間は出さない）
function NewGroupButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled: boolean;
}) {
  const dropData: DropData = {
    groupKey: null,
    label: "グループを追加",
    newGroup: true,
  };
  const { active, setNodeRef, isOver } = useDroppable({
    id: NEW_GROUP_DROP_ID,
    data: dropData,
    disabled,
  });
  const highlighted = isOver && isItemDrag(active);

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      disabled={disabled}
      // 置ける間だけ印を付け、置く位置の判定（dropHitAt）の対象にする。20件のとき・保存中は置けない
      {...(disabled ? {} : { [NEW_GROUP_DROP_ATTR]: "" })}
      {...{ [MOTION_ATTR]: "new-group" }}
      className={`min-h-12 rounded-2xl border-2 border-dashed px-4 py-2 text-brand press-soft hover:bg-brand-soft disabled:opacity-50 disabled:hover:bg-transparent ${dropAreaBorder(
        highlighted,
        "border-line-strong",
      )} ${highlighted ? "bg-brand-soft" : ""}`}
    >
      <span aria-hidden="true">＋ </span>グループを追加
    </button>
  );
}

// SC-09-6：未分類の欄へドラッグして離すと戻す（D-58）。
// D-183（利用者の指示）：欄を押すと、項目の最後に入力欄を開く。項目があるときは、項目の並びの最後に丸い「＋」も出す（D-229）
function UnclassifiedArea({
  items,
  disabled,
  selection,
  onSelectItem,
  gap,
  heldHeight,
  adding,
  onAddItem,
  adder,
}: {
  items: PackingListItem[];
  disabled: boolean;
  selection: ReadonlySet<number>;
  onSelectItem: (itemId: number) => void;
  gap: ChipGap | null;
  // D-225：動かしている項目の元の場所を詰めた後に保つ、項目の並びの高さ（詰めていなければ null）
  heldHeight: number | null;
  // どこかの欄に入力欄を開いているか
  adding: boolean;
  // 項目の最後に入力欄を開く
  onAddItem: () => void;
  // D-183：開いた入力欄（開いていなければ出さない）
  adder: ReactNode;
}) {
  const dropData: DropData = { groupKey: null, label: "未分類" };
  // D-224：置く位置はすき間で示すので、欄の枠は強調しない
  const { setNodeRef } = useDroppable({
    id: UNGROUPED_DROP_ID,
    data: dropData,
    disabled,
  });
  // 押し始めにどこかの入力欄を開いていたか。開いていたら、欄を押しても閉じるだけにする（SC-07 の空きと同じ、D-134）
  const addingAtPointerDown = useRef(false);
  const empty = items.length === 0 && gap === null && !adder;

  return (
    <section
      ref={setNodeRef}
      aria-label="未分類"
      {...{ [DROP_KEY_ATTR]: "", [MOTION_ATTR]: "area:" }}
      className="relative flex flex-col gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-white px-4 py-3"
    >
      {/* 欄の見出し・余白を押すと開く。項目の間は、項目の押し間違いで開かないよう対象にしない（項目の並びが上に重なる）。
          キーボード・読み上げでは、項目がないときだけこのボタンを使い、項目があるときは項目の並びの最後の丸い「＋」を使う */}
      <button
        type="button"
        onPointerDown={() => {
          addingAtPointerDown.current = adding;
        }}
        onClick={(event) => {
          // 指・マウスで押したときは、開いていた入力欄を閉じるだけにする。キーボード（detail が0）はいつも開く
          if (event.detail !== 0 && addingAtPointerDown.current) return;
          onAddItem();
        }}
        disabled={disabled}
        tabIndex={empty ? undefined : -1}
        aria-hidden={empty ? undefined : true}
        aria-label="未分類に項目を追加"
        className="absolute inset-0 cursor-text rounded-[14px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />
      {/* 見出しを押しても下のボタンに届くよう、見出しは押す対象にしない */}
      <h2 className="pointer-events-none relative font-bold text-muted">
        未分類
        <span className="inline-block text-sm font-normal whitespace-nowrap">
          （{items.length}件）
        </span>
      </h2>
      <ItemChips
        items={items}
        disabled={disabled}
        selection={selection}
        onSelect={onSelectItem}
        gap={gap}
        heldHeight={heldHeight}
        adder={adder}
        // D-183（利用者の指示）：項目があるときは、項目の並びの最後に丸い「＋」を出す（丸と同じ形、D-229）
        addButton={
          !adder &&
          items.length > 0 && (
            <AddItemButton
              onClick={onAddItem}
              disabled={disabled}
              label="未分類に項目を追加"
            />
          )
        }
      />
    </section>
  );
}

// D-229（利用者が案から選んだ）：丸・未分類の項目の並びの最後の丸い「＋」。項目と同じ高さの点線の丸にし、行を増やさずに
// 「ここに足す」を形で示す。押すと、項目の最後に入力欄を開く。
// 別の欄で入力欄を開いたまま押しても届くよう、押し始めはカーソルを動かさない（keepAddFieldProps）。
// label は読み上げの名前で、どの欄に足すかを添える。押せる範囲は44px四方以上（tap-target、D-73）。
// 丸の中にあるが、「…」と同じく押し続けても丸を持ち上げない（data-no-drag、D-98）
function AddItemButton({
  onClick,
  disabled,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      data-no-drag
      {...keepAddFieldProps}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="tap-target flex items-center rounded-3xl border border-dashed border-line-strong px-4 py-2 text-brand press hover:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
    >
      {/* 項目の名前の1行と同じ高さにして、項目の丸と大きさをそろえる */}
      <span className="flex h-[1lh] items-center">
        <Icon name="plus" className="size-5" />
      </span>
    </button>
  );
}

// D-180：置く位置のすき間。index はその欄に出している項目の中の番号（その項目の前）、label は大きさを合わせる名前
type ChipGap = { index: number; label: string };

// SC-09-7：チェックの印は出さず、持ち物を直接ドラッグして移す。押すと移し先を選べる（利用者の指示）
function ItemChips({
  items,
  disabled,
  selection,
  onSelect,
  gap,
  heldHeight,
  adder,
  addButton,
}: {
  items: PackingListItem[];
  disabled: boolean;
  selection: ReadonlySet<number>;
  onSelect: (itemId: number) => void;
  gap: ChipGap | null;
  heldHeight: number | null;
  adder?: ReactNode;
  // D-229：項目の並びの最後に置く丸い「＋」
  addButton?: ReactNode;
}) {
  // 動かしている項目。D-112：選んだ持ち物をつかんだときは、一緒に移るほかの選んだ持ち物も動かしている項目にする
  const { active } = useDndContext();
  const activeItemId =
    active !== null && !isCircleId(active.id) ? Number(active.id) : null;
  const movingSelection = activeItemId !== null && selection.has(activeItemId);
  // D-227：最後の入力欄・丸い「＋」も、項目の並びが変わったらなめらかに動かす
  const adderMotionKey = useId();

  if (items.length === 0 && gap === null && !adder && !addButton) return null;

  const chips = items.map((item, index) => (
    <ItemChip
      key={item.id}
      item={item}
      seq={index}
      disabled={disabled}
      selected={selection.has(item.id)}
      moving={
        item.id === activeItemId || (movingSelection && selection.has(item.id))
      }
      collapse={heldHeight !== null}
      onSelect={() => onSelect(item.id)}
    />
  ));
  if (gap) {
    chips.splice(gap.index, 0, <ChipGapMark key="gap" label={gap.label} />);
  }

  // 利用者の指示：スマホの指でつかみやすいよう、持ち物の左右の間をあける。上下は画面を広く使えるよう詰める（D-73）。
  // D-183：開いた入力欄は最後に1行を使い、丸い「＋」（D-229）は項目の並びの最後に置く。置く位置の判定（chipPlacement）には入れない。
  // 未分類の欄を押すボタン（UnclassifiedArea）より前に出す（relative）
  return (
    <ul
      {...{ [CHIP_LIST_ATTR]: "" }}
      className="relative flex flex-wrap gap-x-3 gap-y-2"
      style={heldHeight === null ? undefined : { minHeight: heldHeight }}
    >
      {chips}
      {addButton && (
        <li {...{ [MOTION_ATTR]: adderMotionKey }} className="flex">
          {addButton}
        </li>
      )}
      {adder && (
        <li {...{ [MOTION_ATTR]: adderMotionKey }} className="w-full">
          {adder}
        </li>
      )}
    </ul>
  );
}

// D-180：置く位置にすき間を出す（D-225：置く位置が今と同じなら元の場所に）。D-224（利用者が案から選んだ）：SC-07（D-216）と同じく、
// 点線の枠や色は付けず、ほかの項目がずれてできる空きだけで示す。動かしている項目と同じ名前・枠の太さで大きさをそろえる（名前は見せない）
function ChipGapMark({ label }: { label: string }) {
  return (
    <li
      aria-hidden="true"
      {...{ [CHIP_GAP_ATTR]: "" }}
      className="min-w-0 max-w-full"
    >
      <span className="block max-w-full border border-transparent px-4 py-2 wrap-break-word text-transparent select-none">
        {label}
      </span>
    </li>
  );
}

function ItemChip({
  item,
  seq,
  disabled,
  selected,
  moving,
  collapse,
  onSelect,
}: {
  item: PackingListItem;
  // D-180：欄に出している項目の中の番号。置く位置を画面の位置で決めるのに使う（chipPlacement）
  seq: number;
  disabled: boolean;
  // D-112：選んでいるか
  selected: boolean;
  // 動かしているところか（つかんだ項目と、一緒に移る選んだ項目、D-112）
  moving: boolean;
  // D-225：動かしている項目の元の場所を詰めるか
  collapse: boolean;
  onSelect: () => void;
}) {
  // 選んだ持ち物をつかむと、選んだ持ち物をまとめて移す（D-112）
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: item.id,
    disabled,
    attributes: { roleDescription: "並べ替え・グループへ移動できる項目" },
  });

  return (
    // D-225（利用者の指示）：動かしている項目は元の場所に残さない（SC-07 と同じ）。最初に動かすまでは見えないまま場所を空け、
    // 動かしたら詰める（置く位置にすき間を出す）。キーボードで動かしているときにカーソルを失わないよう、消さずに画面の外へ出し（sr-only）、
    // 置く位置の判定（chipPlacement）に入れないよう番号の印を外す
    <li
      {...(moving && collapse ? {} : { [CHIP_SEQ_ATTR]: seq })}
      className={
        moving && collapse
          ? "sr-only"
          : `min-w-0 max-w-full ${moving ? "opacity-0" : ""}`
      }
    >
      {/* D-58（利用者の指示で変更）：持ち手を出さず、名前のどこからでも動かせる。
          キーボードでも、このボタンから持ち上げて移動できる。
          押す（Enter キー）と選ぶ・外す（D-112、利用者の指示）。
          ドラッグが始まった後は dnd-kit が click を止めるので、両方は起きない */}
      <button
        ref={setNodeRef}
        type="button"
        {...attributes}
        aria-pressed={selected}
        {...listeners}
        onClick={onSelect}
        data-item-chip={item.id}
        // D-227：位置が変わったらなめらかに動かす。動かしている項目は浮かぶ名前で見せるので対象にしない
        {...(moving ? {} : { [MOTION_ATTR]: `item:${item.id}` })}
        disabled={disabled}
        // 角の丸みは一定（1行なら両端が丸い形のまま）。完全な丸（rounded-full）だと、名前が2行以上のときに楕円になり、角から文字がはみ出す
        className={`relative max-w-full cursor-grab touch-manipulation rounded-3xl border px-4 py-2 text-left wrap-break-word hover:border-brand select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${
          selected
            ? "border-brand bg-brand-soft"
            : "border-line-strong bg-background"
        }`}
      >
        {/* 選んでも幅や文字の位置が変わらないよう、丸い印は右上に重ねる（D-73・D-112、利用者の指示）。 */}
        {selected && (
          <span className="absolute -top-2 -right-2 flex">
            <SelectMark selected />
          </span>
        )}
        <span className="min-w-0">{item.name}</span>
      </button>
    </li>
  );
}

// V-21・D-102：よく使うグループの保存（API-40）で出す文。理由は code で見分ける（D-53）
function favoriteErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "saved_group_limit_reached") {
      return "保存できるのは100件までです。";
    }
    if (error.code === "validation_error") {
      return Object.values(error.errors).flat()[0] ?? error.message;
    }
  }

  return NETWORK_ERROR_MESSAGE;
}
