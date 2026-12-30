"use client";

import {
  closestCenter,
  DndContext,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { useDragSensors } from "@/components/dragSensors";
import {
  focusNextAfterRemoval,
  useInputModality,
} from "@/components/menuFocus";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import {
  CombinedViewCard,
  type CombinedViewRemovedReason,
} from "@/features/combined-views/CombinedViewCard";
import {
  MAX_COMBINED_VIEWS,
  MIN_COMBINED_LISTS,
} from "@/features/combined-views/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { writeStored } from "@/lib/deviceMemory";
import { dropSearchParam } from "@/lib/dropSearchParam";
import { keepOfflineOnly, saveOffline } from "@/lib/offlineContents";
import {
  OFFLINE_READ_TIMEOUT_MS,
  type OfflineReading,
} from "@/lib/offlineReading";
import { useReusedRender } from "@/lib/pageReuse";
import { PUBLIC_BAR_KEY } from "@/lib/publicBar";
import { useTypingOnTouch } from "@/lib/useTypingOnTouch";
import type {
  CombinedView,
  CombinedViewIndex,
  ListSort,
  PackingListIndex,
  PackingListSummary,
  PublicListsSummary,
} from "@/types/api";
import { clearCarriedNotice, peekCarriedNotice } from "./carriedNotice";
import { restrictToVerticalAxis } from "./itemSorting";
import {
  rememberListPublications,
  withRememberedPublication,
} from "./listPublications";
import { HiddenListsSection } from "./HiddenListsSection";
import { ListSortMenu } from "./ListSortMenu";
import { MyPublicListsCard } from "./MyPublicListsCard";
import { NewListButton } from "./NewListButton";
import {
  intoCustomOrder,
  sortLists,
  withPositions,
  type SortableCard,
} from "./listSort";
import { OwnListCard, type RemovedReason } from "./OwnListCard";
import { OwnListSearchBar } from "./OwnListSearchBar";
import { PublicListsBar } from "./PublicListsBar";
import { MAX_LISTS } from "./validation";
import { currentRevision, nextRevision } from "./memoryRevision";
import { withSeenLists } from "./seenLists";
import { placeReordered, useOwnListSearch } from "./useOwnListSearch";

// 02_画面配置 共通4：ほかの結果通知と同じく、5秒で消す
const NOTICE_DURATION_MS = 5000;

// D-304：端末に覚えた一覧で出している間、読み直せなかったときに、もう一度読むまでの時間（リストの画面と同じ）
const REREAD_MS = 5000;

// D-170：カードを上下に動かすだけにする
const DRAG_MODIFIERS = [restrictToVerticalAxis];

// 画面読み上げで伝える文。dnd-kit の既定は英語なので、日本語にする
function screenReaderInstructions(cardName: string) {
  return {
    draggable: `並べ替えるときは、${cardName}のカードでスペースキーを押して持ち上げ、上下の矢印キーで動かし、スペースキーで置きます。Escキーでやめます。`,
  };
}

const LIST_INSTRUCTIONS = screenReaderInstructions("リスト");
// D-171：まとめ表示のカードも、リストのカードと同じ操作で並べ替える
const VIEW_INSTRUCTIONS = screenReaderInstructions("まとめ表示");

function sortAnnouncements(
  cards: readonly { id: number; name: string }[],
): Announcements {
  const nameOf = (id: number | string) =>
    `「${cards.find((card) => card.id === id)?.name ?? ""}」`;
  const placeOf = (id: number | string) =>
    `${cards.findIndex((card) => card.id === id) + 1}番目`;
  return {
    onDragStart: ({ active }) => `${nameOf(active.id)}を持ち上げました。`,
    onDragOver: ({ active, over }) =>
      over
        ? `${nameOf(active.id)}を${placeOf(over.id)}へ動かしています。`
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)}を${placeOf(over.id)}に置きました。`
        : `${nameOf(active.id)}を元の位置に戻しました。`,
    onDragCancel: ({ active }) =>
      `${nameOf(active.id)}の並べ替えをやめました。`,
  };
}

/**
 * D-170：マウスで動かした後のクリックを1回だけ止める。dnd-kit はクリックを React に届かないよう止めるが、
 * カードはリンクなので、そのままだとブラウザが行き先を読み込み直してしまう（next/link の処理が動かないため）。
 */
function preventClickAfterDrag() {
  const stop = (event: MouseEvent) => event.preventDefault();
  window.addEventListener("click", stop, { capture: true, once: true });
  // クリックにならなかった（指で動かした・カードの外で離した）ときは、次の操作を止めないよう外す
  setTimeout(
    () => window.removeEventListener("click", stop, { capture: true }),
    100,
  );
}

// D-170・D-171：本人が選んだ並び順と、そのときの並べた位置（リスト・まとめ表示のID → sort_order）
type Arrangement = {
  // 何番目の操作か。この操作を保存し終えてから読んだ一覧が届いたら、そちらを出す
  gen: number;
  sort: ListSort;
  positions: ReadonlyMap<number, number | null>;
};

// 並び順を選べるカードの種類。リスト一覧（D-170）とまとめ表示（D-171）は別々に選ぶ
type ArrangementTarget = "lists" | "views";

// D-198：最後に出していた一覧（読み直した・並べ直した・ほかの画面で見たリストを重ねた後の内容）と、そのときの番号（memoryRevision）。
// 使い回した画面は最初に開いたときの一覧を持ち続けるので、もう一度開いたときはこちらから始める（D-148 のほかの画面と同じ）。
// メモリだけに持ち、ログイン・ログアウトの後はページを読み込み直す（lib/reloadTo.ts）
type KnownIndex = {
  lists: PackingListSummary[];
  listSort: ListSort;
  combinedViews: CombinedView[];
  combinedViewSort: ListSort;
  publicListsSummary: PublicListsSummary;
  revision: number;
};
let lastKnownIndex: KnownIndex | null = null;

// 並び順・ピン留め・非表示の保存（API-77〜80・86〜89）の列。押した順に1つずつ送る（後の並べ替えが先に届いて、前の順で上書きされないように）。
// D-238：使い回した画面を開き直したとき（D-148）の読み直しも、
// 前に出していた画面で押した保存が終わってから読むよう、画面をまたいで1つにする
// （保存の途中でリストを開いて「←」で戻ると、保存の前の一覧が届き、隠したリストが一覧に戻ってしまった）
let indexSaves: Promise<void> = Promise.resolve();

// 保存を列の後ろに足す（前の保存が終わってから送る）
function queueIndexSave(save: () => Promise<void> | void): void {
  indexSaves = indexSaves.then(save);
}

// 列にある保存がすべて終わってから next を行う
function afterIndexSaves<T>(next: () => Promise<T>): Promise<T> {
  return indexSaves.then(next);
}

/**
 * D-170・D-171：届いた一覧に、選んだ並び順と並べた位置を当てて並べ直す。
 * 操作の後に増えたもの（作った・参加した）は、まだ並べていないものとして扱う（API-05・65 と同じく、手動で並べ替えでは一番上）。
 */
function arrange<T extends SortableCard>(
  cards: T[],
  { sort, positions }: Arrangement,
): T[] {
  return sortLists(
    cards.map((card) => {
      const sortOrder = positions.get(card.id) ?? null;
      return card.sort_order === sortOrder
        ? card
        : { ...card, sort_order: sortOrder };
    }),
    sort,
  );
}

// D-218：ピン留め・外すの操作。gen は操作の番号（arrangeCount）で、これより前に読んだ一覧にだけ重ねる
type PinChange = { pinned: boolean; gen: number };

/**
 * D-218：保存を待たずに、ピン留めの操作をまだ反映していない一覧（その操作より前に読んだもの）に重ね、先頭へ並べ直す。
 */
function withPinChanges(
  lists: PackingListSummary[],
  changes: ReadonlyMap<number, PinChange>,
  sourceGen: number,
  sort: ListSort,
): PackingListSummary[] {
  if (changes.size === 0) return lists;
  let changed = false;
  const result = lists.map((list) => {
    const change = changes.get(list.id);
    if (!change || change.gen <= sourceGen || list.is_pinned === change.pinned)
      return list;
    changed = true;
    return { ...list, is_pinned: change.pinned };
  });
  return changed ? sortLists(result, sort) : lists;
}

// D-238：一覧から非表示にする・戻すの操作。ピン留め（PinChange）と同じく、操作より前に読んだ一覧にだけ重ねる
type HideChange = { hidden: boolean; gen: number };

/**
 * D-238：保存を待たずに、非表示・戻すの操作をまだ反映していない一覧に重ねる。並び順は変えない（隠しても位置を保つ）
 */
function withHideChanges(
  lists: PackingListSummary[],
  changes: ReadonlyMap<number, HideChange>,
  sourceGen: number,
): PackingListSummary[] {
  if (changes.size === 0) return lists;
  let changed = false;
  const result = lists.map((list) => {
    const change = changes.get(list.id);
    if (!change || change.gen <= sourceGen || list.is_hidden === change.hidden)
      return list;
    changed = true;
    return { ...list, is_hidden: change.hidden };
  });
  return changed ? result : lists;
}

// D-238：非表示・戻した後のカーソルの移し先。消えたカード・行にカーソルがあったときだけ移す
type HideFocus = { from: "card" | "hidden"; index: number; listId: number };

// D-260：削除（API-92）・抜けた（API-93）リストを「元に戻す」ための情報。消したカード・行（from）と、消す前の内容を持つ
type RemovalUndo = {
  kind: "delete" | "leave";
  list: PackingListSummary;
  from: "card" | "hidden";
};

// D-260：「元に戻す」で出し直したリスト。gen は操作の番号（arrangeCount）で、これより前に読んだ一覧にないときだけ足す
type RestoredList = { list: PackingListSummary; gen: number };

/**
 * D-260：「元に戻す」を押したリストを、戻す処理が終わる前に読んだ一覧（その操作より前に読んだもの）にも足し、
 * 並び順の位置へ並べ直す（Laravel は更新日時を変えずに戻すので、読み直しても同じ位置に出る）
 */
function withRestoredLists(
  lists: PackingListSummary[],
  restored: ReadonlyMap<number, RestoredList>,
  sourceGen: number,
  sort: ListSort,
): PackingListSummary[] {
  if (restored.size === 0) return lists;
  const present = new Set(lists.map((list) => list.id));
  const added = [...restored.values()]
    .filter(({ list, gen }) => gen > sourceGen && !present.has(list.id))
    .map(({ list }) => list);
  return added.length > 0 ? sortLists([...lists, ...added], sort) : lists;
}

// D-260：戻せなかった理由。上限・リンクで共有中は、作成・参加と同じく Laravel の文をそのまま出す
function undoErrorMessage(failure: unknown): string {
  if (!(failure instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  switch (failure.code) {
    case "list_limit_reached":
    case "member_limit_reached":
    case "joined_list_limit_reached":
    case "list_not_private":
      return failure.message;
    // 抜けた後に所有者がリストを削除した・次の日の0時の整理で消えた
    case "not_found":
      return "このリストは見つかりません。";
    default:
      return NETWORK_ERROR_MESSAGE;
  }
}

// D-238：リストを開いたときに「非表示のリスト」を開いていたか。リストから「←」で戻ったときだけ開いたままにする。
// メモリだけに持ち、ほかの開き方では毎回たたんで始める
let hiddenOpenOnReturn = false;

// D-256：「メール認証が完了しました。」を出した描画の印（renderId）。メモリだけに持つ
const shownVerifiedNotices = new Set<string>();

type Props = {
  lists: PackingListSummary[];
  // D-170：本人が選んでいる並び順（API-05 の meta）。lists はこの順で届く
  listSort: ListSort;
  // D-124：本人のまとめ表示。0件なら一覧の上に何も足さない
  combinedViews: CombinedView[];
  // D-171：まとめ表示のカードの並び順（API-65 の meta）。combinedViews はこの順で届く
  combinedViewSort: ListSort;
  // D-204：「自分の公開リスト」のカードに出す、公開リストの件数といいね・コピーした人の合計（API-05 の meta）
  publicListsSummary: PublicListsSummary;
  // D-148：ページが描くたびに作る印。手元に残した画面を使い回したかを見分ける
  renderId: string;
  // D-256：メール認証を済ませて移ってきたとき（`?verified=1`）。結果をほかの通知と同じく画面下に出す
  emailVerified?: boolean;
  // D-304：通信できなくて、端末に覚えた一覧で出しているとき（features/offline/OfflineScreen）。通信が戻るまで読み直し続ける
  offline?: OfflineReading;
  // 一覧の下に置くもの（「公開リストを探す」）。右下の「＋」と画面下の通知に隠れないよう、この後ろに余白を足す。
  // リストが多いときは出さず、代わりに画面の下の帯（PublicListsBar）を出す（D-209）
  children: ReactNode;
};

/**
 * SC-05 自分のリストのカードの並びと、削除・複製・共同編集から抜けた結果の通知（D-120・D-119）。
 * まとめ表示（D-124）が1件以上あるときだけ、リストの上に「まとめ表示」、リストの上に「リスト一覧」の見出しを出す（利用者の指示）。
 * 新しいリストを作る右下の丸い「＋」（D-177）は、画面下の通知の上に浮かべるのでここに置く。
 * 100件のときに押せないかは、出しているリストから数える（削除・抜けたらすぐ押せるようにする）。
 */
export function OwnListIndex({
  lists: receivedLists,
  listSort: receivedSort,
  combinedViews: receivedViews,
  combinedViewSort: receivedViewSort,
  publicListsSummary: receivedSummary,
  renderId,
  emailVerified = false,
  offline,
  children,
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  // D-148：手元に残した画面を使い回して出したときは、出した直後に裏で一覧（API-05）とまとめ表示（API-65）を読み直して
  // 取り込む。router.refresh は手元に残したほかの画面（リストの内容など）も捨てるので使わない。
  // 読み直した結果は、そのとき出していた一覧（base）に対してだけ使い、削除などで読み直した新しい一覧が届いたらそちらを出す
  // D-304：端末に覚えた一覧で出したときも、使い回した画面と同じく、出した直後から裏で読み直す
  const reused = useReusedRender(renderId) || offline !== undefined;
  // D-304：通信できなくて読み直せなかったときに、もう一度読むための印と、今出している一覧がサーバーの内容か
  const [rereadTick, setRereadTick] = useState(0);
  const [stale, setStale] = useState(offline !== undefined);
  // D-170：並び順の切り替え・並べ替えは、保存を待たずに画面の並びを変える（D-146 と同じ）。
  // 操作には番号（gen）を付け、それより前に読み始めた一覧が後から届いても、選んだ並びを上から当てて出す
  // （画面を開いた直後に並び順を選ぶと、裏の読み直しが保存の前の並び順を返し、選んだ並びが戻ってしまった）
  // D-171：まとめ表示のカードの並び順も、同じ番号（arrangeCount）と保存の列で扱う
  const arrangeCount = useRef(0);
  const [arrangement, setArrangement] = useState<Arrangement | null>(null);
  const [viewArrangement, setViewArrangement] = useState<Arrangement | null>(
    null,
  );
  // 受け取った一覧（Server Component）が、何番の操作まで保存し終えてから読んだものか。
  // 読み直しを頼んだときに requestedGen へ控え、新しい一覧が届いたらその一覧の番号にする
  const [requestedGen, setRequestedGen] = useState(0);
  const [received, setReceived] = useState({
    lists: receivedLists,
    views: receivedViews,
    gen: 0,
  });
  if (received.lists !== receivedLists || received.views !== receivedViews) {
    setReceived({
      lists: receivedLists,
      views: receivedViews,
      gen: requestedGen,
    });
  }
  // D-198：使い回したときは、最後に出していた一覧から始める
  const [latest, setLatest] = useState<{
    base: PackingListSummary[];
    gen: number;
    lists: PackingListSummary[];
    listSort: ListSort;
    combinedViews: CombinedView[];
    combinedViewSort: ListSort;
    publicListsSummary: PublicListsSummary;
    // この内容を読んだ（覚えた）ときの番号。これより後に見たリストの内容を重ねる
    readRevision: number;
  } | null>(() =>
    reused && lastKnownIndex
      ? {
          base: receivedLists,
          gen: 0,
          lists: lastKnownIndex.lists,
          listSort: lastKnownIndex.listSort,
          combinedViews: lastKnownIndex.combinedViews,
          combinedViewSort: lastKnownIndex.combinedViewSort,
          publicListsSummary: lastKnownIndex.publicListsSummary,
          readRevision: lastKnownIndex.revision,
        }
      : null,
  );
  const fresh = latest && latest.base === receivedLists ? latest : null;
  const sourceLists = fresh ? fresh.lists : receivedLists;
  const sourceSort = fresh ? fresh.listSort : receivedSort;
  const sourceGen = fresh ? fresh.gen : received.gen;
  const sourceViews = fresh ? fresh.combinedViews : receivedViews;
  const sourceViewSort = fresh ? fresh.combinedViewSort : receivedViewSort;
  const publicListsSummary = fresh ? fresh.publicListsSummary : receivedSummary;
  // 使い回した画面で、最後に出していた一覧も覚えていなかったとき（ふつうはない）は、見たリストをすべて重ねる
  const sourceRevision = fresh ? fresh.readRevision : 0;
  const arranged =
    arrangement && arrangement.gen > sourceGen ? arrangement : null;
  const listSort = arranged ? arranged.sort : sourceSort;
  // D-198：使い回したときは、一覧を読んだ後に見ていたリストの内容（件数・名前・作ったリスト）を重ねる。
  // ほかの画面で変えた公開・共有の状態も重ねる（D-148）
  const seenLists = useMemo(() => {
    const ordered = arranged ? arrange(sourceLists, arranged) : sourceLists;
    return reused ? withSeenLists(ordered, listSort, sourceRevision) : ordered;
  }, [arranged, sourceLists, reused, listSort, sourceRevision]);
  // D-218：ピン留め・外すを押した後、保存が終わる前に読んだ一覧にも、押した状態を重ねる
  const [pinChanges, setPinChanges] = useState<ReadonlyMap<number, PinChange>>(
    () => new Map(),
  );
  // D-238：非表示・戻すを押した後、保存が終わる前に読んだ一覧にも、押した状態を重ねる
  const [hideChanges, setHideChanges] = useState<
    ReadonlyMap<number, HideChange>
  >(() => new Map());
  // D-260：「元に戻す」を押したリスト。戻す処理が終わる前に読んだ一覧にも出す
  const [restoredLists, setRestoredLists] = useState<
    ReadonlyMap<number, RestoredList>
  >(() => new Map());
  const lists = withRestoredLists(
    withHideChanges(
      withPinChanges(
        reused ? seenLists.map(withRememberedPublication) : seenLists,
        pinChanges,
        sourceGen,
        listSort,
      ),
      hideChanges,
      sourceGen,
    ),
    restoredLists,
    sourceGen,
    listSort,
  );
  const arrangedViews =
    viewArrangement && viewArrangement.gen > sourceGen ? viewArrangement : null;
  const combinedViews = arrangedViews
    ? arrange(sourceViews, arrangedViews)
    : sourceViews;
  const combinedViewSort = arrangedViews ? arrangedViews.sort : sourceViewSort;
  // 読み直しを始める。出していた一覧（base）と、届く内容の約束を返す。
  // 並び順の保存の途中なら、終わってから読む（保存の前の並び順が届かないように）
  const startRevalidate = useEffectEvent(() => {
    const gen = arrangeCount.current;
    return {
      base: receivedLists,
      gen,
      readRevision: currentRevision(),
      request: afterIndexSaves(() =>
        Promise.all([
          // 画面を開いた操作なので、ログインの期限を延ばす（D-36）
          clientApi<PackingListIndex>("/lists", {
            userActivity: true,
            includeMeta: true,
            timeoutMs: offline && OFFLINE_READ_TIMEOUT_MS,
          }),
          clientApi<CombinedViewIndex>("/combined-views", {
            userActivity: true,
            includeMeta: true,
            timeoutMs: offline && OFFLINE_READ_TIMEOUT_MS,
          }),
        ]),
      ),
    };
  });
  const handleRevalidateFailure = useEffectEvent((failure: unknown) => {
    // 通信の失敗では、出している一覧のままにする（自動では送り直さない）
    if (redirectIfAuthError(failure)) return;
    // D-304：端末に覚えた一覧で出している間は、通信が戻るまで少し待っては読み直す
    if (stale) setTimeout(() => setRereadTick((tick) => tick + 1), REREAD_MS);
  });
  const handleRevalidated = useEffectEvent(() => {
    if (!stale) return;
    setStale(false);
    offline?.onFresh();
  });
  useEffect(() => {
    if (!reused) rememberListPublications(receivedLists);
  }, [receivedLists, reused]);
  useEffect(() => {
    if (!reused) return;
    let cancelled = false;
    const { base, gen, readRevision, request } = startRevalidate();
    request.then(
      ([freshLists, freshViews]) => {
        if (!cancelled) {
          rememberListPublications(freshLists.data, readRevision);
          setLatest({
            base,
            gen,
            lists: freshLists.data,
            listSort: freshLists.meta.list_sort,
            combinedViews: freshViews.data,
            combinedViewSort: freshViews.meta.combined_view_sort,
            publicListsSummary: freshLists.meta.public_lists_summary,
            readRevision,
          });
          handleRevalidated();
        }
      },
      (failure: unknown) => {
        if (!cancelled) handleRevalidateFailure(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reused, rereadTick]);
  const combinedHeadingId = useId();
  const listsHeadingId = useId();
  const dndId = useId();
  // D-171：まとめ表示のカードはリストのカードと別に並べ替える（「まとめ表示」と「リスト一覧」の間はまたげない）
  const viewDndId = useId();
  // 削除したリスト。読み直しが届く前でも、すぐ一覧から外す
  const [removedIds, setRemovedIds] = useState<ReadonlySet<number>>(
    () => new Set(),
  );
  // D-256：まとめ表示（SC-20）を削除して戻ったとき・メール認証を済ませて移ってきたときの結果（画面下の通知で出す）
  const [carried] = useState(peekCarriedNotice);
  // D-256：SC-20 で削除したまとめ表示は、手元に残した一覧を使い回して戻ったときも、読み直しを待たずに外す
  const [removedViewIds, setRemovedViewIds] = useState<ReadonlySet<number>>(
    () =>
      new Set(
        carried?.removedCombinedViewId === undefined
          ? []
          : [carried.removedCombinedViewId],
      ),
  );
  const [swipeOpenId, setSwipeOpenId] = useState<number | null>(null);
  const [swipeOpenViewId, setSwipeOpenViewId] = useState<number | null>(null);
  // 手元に残した画面（D-148）を使い回して戻ったときは、移ってきたときの印（`?verified=1`）のまま描き直されるので、
  // 同じ描画（renderId）では1回だけ出す。
  // D-260：リストを削除した・抜けた後は「元に戻す」を添え、戻すための情報（undo）を持つ
  const [notice, setNotice] = useState<
    string | { text: string; undo: RemovalUndo } | null
  >(
    () =>
      carried?.text ??
      (emailVerified && !shownVerifiedNotices.has(renderId)
        ? "メール認証が完了しました。"
        : null),
  );
  // D-170：並び順・並べ替えを保存できなかった理由。次に並び順を変えるまで出す
  const [sortError, setSortError] = useState<string | null>(null);
  const sensors = useDragSensors(sortableKeyboardCoordinates);
  const listRef = useRef<HTMLUListElement>(null);
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const viewListRef = useRef<HTMLUListElement>(null);
  // 外したカードの位置。外した後に、同じ位置のカード（なければ1つ上）へカーソルを移す。
  // D-257：「非表示のリスト」の行から外したときは、同じ位置の行の「一覧に戻す」へ
  const focusAfterRemoval = useRef<{
    from: "card" | "hidden";
    index: number;
  } | null>(null);
  // D-189：消した後に次のカードへ移すかを、最後の操作がキーボードかで決める
  useInputModality();
  const focusAfterViewRemoval = useRef<number | null>(null);
  // D-260：キーボードで「元に戻す」を押したときに、戻したカード（非表示のリストは、その行）へカーソルを移す
  const focusAfterUndo = useRef<{
    from: "card" | "hidden";
    listId: number;
  } | null>(null);
  // D-238：「非表示のリスト」の開閉ボタンと中の行。カードがなくなったときのカーソルの移し先にも使う
  const hiddenToggleRef = useRef<HTMLButtonElement>(null);
  const hiddenRowsRef = useRef<HTMLUListElement>(null);
  const focusAfterHide = useRef<HideFocus | null>(null);
  const [hiddenOpen, setHiddenOpen] = useState(() => hiddenOpenOnReturn);
  useEffect(() => {
    hiddenOpenOnReturn = false;
  }, []);
  // 削除・抜けたリストを除いた、本人が見られるリスト（非表示のリストを含む）
  const shownLists = lists.filter((list) => !removedIds.has(list.id));
  // D-238：一覧のカードに出すリストと、一覧の下の「非表示のリスト」に出すリスト
  const visibleLists = shownLists.filter((list) => !list.is_hidden);
  const hiddenLists = shownLists.filter((list) => list.is_hidden);
  // 検索で隠れたリストもまとめ表示に含まれるので、絞り込み前のカードの件数を使う。
  const uncheckedCountsByListId = new Map(
    shownLists.map((list) => [list.id, list.unchecked_items_count]),
  );
  // D-206：リスト名・カテゴリーで絞り込んだ結果。カードの表示と並べ替えに使い、100件の上限・まとめ表示のリスト選びなどは shownLists で決める。
  // D-238：絞り込むのは一覧に出しているリストだけ。検索欄を出す10件には非表示のリストも数える
  const search = useOwnListSearch(visibleLists, "own", shownLists);
  const { results } = search;
  // D-209：リストが多いときは、公開リストの2つの入口を画面の下に固定する。検索欄と同じ件数から出し、
  // スマホで検索の言葉を入れている間は、右下の「＋」と一緒に隠す（SC-07 の帯と同じ、D-134）
  const hasPublicBar = search.available;
  const typingOnTouch = useTypingOnTouch();
  const hidesBottom = hasPublicBar && typingOnTouch;
  // D-209：次に開いたとき、一覧が届く前の骨組みから帯を出せるよう、出していたかをこの端末に覚える
  useEffect(() => {
    writeStored(PUBLIC_BAR_KEY, hasPublicBar ? "1" : null);
  }, [hasPublicBar]);
  const shownViews = combinedViews.filter(
    (view) => !removedViewIds.has(view.id),
  );
  // D-124：まとめ表示は2件以上のリストを並べるので、見られるリストが1件以下なら「まとめ表示を作る」を出さない
  const combineChoices =
    shownLists.length >= MIN_COMBINED_LISTS ? shownLists : null;
  const combinedLimitReached = shownViews.length >= MAX_COMBINED_VIEWS;

  // D-198：出している一覧を覚え、次に使い回して開いたときはここから始める
  const rememberShownIndex = useEffectEvent(() => {
    const index = {
      lists: shownLists,
      listSort,
      combinedViews: shownViews,
      combinedViewSort,
      publicListsSummary,
    };
    lastKnownIndex = { ...index, revision: nextRevision() };
    // D-304：通信できないときのために端末にも覚え、見られなくなったリスト・まとめ表示の中身は消す。
    // 端末に覚えた一覧で出している間は、その後に開いたリストの分を消さないよう、読み直せてから行う
    if (stale) return;
    saveOffline("index", index);
    keepOfflineOnly(
      shownLists.map((list) => list.id),
      shownViews.map((view) => view.id),
    );
  });
  useEffect(() => {
    rememberShownIndex();
  }, [
    seenLists,
    hideChanges,
    restoredLists,
    removedIds,
    combinedViews,
    removedViewIds,
    combinedViewSort,
    publicListsSummary,
    stale,
  ]);
  // D-50・D-119：100件の上限は自分のリストだけで数える（参加しているリストは数えない）
  const listLimitReached =
    shownLists.filter((list) => list.is_owner).length >= MAX_LISTS;

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // D-256：受け取った通知は、ほかの画面・再読み込み・使い回した画面で出し直さない
  useEffect(clearCarriedNotice, []);
  useEffect(() => {
    if (!emailVerified) return;
    shownVerifiedNotices.add(renderId);
    dropSearchParam("verified");
  }, [emailVerified, renderId]);

  // 消したカードにあったカーソルを、次に操作できるカードへ移す。0件になったら空の表示へ。
  // D-189：キーボードで操作していたときだけ。指・マウスでは移さない（focusNextAfterRemoval）
  useEffect(() => {
    const pending = focusAfterRemoval.current;
    if (pending === null) return;
    focusAfterRemoval.current = null;
    const links =
      listRef.current?.querySelectorAll<HTMLElement>("[data-list-link]") ?? [];
    // D-257：非表示の行から外したら、同じ位置（なければ1つ上）の行の「一覧に戻す」へ。
    // 行がなくなったら（「非表示のリスト」も消える）、最初のカード（なければ空の表示）へ
    const restoreButtons =
      pending.from === "hidden"
        ? (hiddenRowsRef.current?.querySelectorAll<HTMLElement>(
            "[data-restore-list]",
          ) ?? [])
        : [];
    const target =
      restoreButtons.length > 0
        ? restoreButtons[Math.min(pending.index, restoreButtons.length - 1)]
        : pending.from === "hidden"
          ? (links[0] ?? emptyRef.current)
          : links.length > 0
            ? links[Math.min(pending.index, links.length - 1)]
            : // D-238：一覧のカードがなくなっても非表示のリストがあれば、「非表示のリスト」へ
              (emptyRef.current ?? hiddenToggleRef.current);
    focusNextAfterRemoval(target);
  }, [removedIds]);

  // D-238：非表示にしたカード・戻した行にあったカーソルを移す。非表示にしたら次のカード（なければ「非表示のリスト」）へ、
  // 戻したら「非表示のリスト」の次の行（なければ戻したカード）へ
  useEffect(() => {
    const pending = focusAfterHide.current;
    if (!pending) return;
    focusAfterHide.current = null;
    const [rows, fallback] =
      pending.from === "card"
        ? [
            listRef.current?.querySelectorAll<HTMLElement>("[data-list-link]"),
            hiddenToggleRef.current,
          ]
        : [
            hiddenRowsRef.current?.querySelectorAll<HTMLElement>(
              "[data-restore-list]",
            ),
            listRef.current?.querySelector<HTMLElement>(
              `[data-list-card="${pending.listId}"] [data-list-link]`,
            ),
          ];
    const target =
      rows && rows.length > 0
        ? rows[Math.min(pending.index, rows.length - 1)]
        : fallback;
    focusNextAfterRemoval(target);
  }, [hideChanges]);

  // D-260：キーボードで「元に戻す」を押したときは、押したボタンが通知ごと消えるので、戻したカード（非表示のリストは、その行の名前。
  // 「非表示のリスト」をたたんでいれば、その開閉ボタン）へカーソルを移す。指・マウスでは移さない（D-189）
  useEffect(() => {
    const pending = focusAfterUndo.current;
    if (!pending) return;
    focusAfterUndo.current = null;
    const target =
      pending.from === "hidden"
        ? (hiddenRowsRef.current?.querySelector<HTMLElement>(
            `[data-hidden-list="${pending.listId}"] a[href]`,
          ) ?? hiddenToggleRef.current)
        : listRef.current?.querySelector<HTMLElement>(
            `[data-list-card="${pending.listId}"] [data-list-link]`,
          );
    focusNextAfterRemoval(target);
  }, [restoredLists]);

  // D-124：消したまとめ表示のカードにあったカーソルを、次のまとめ表示へ移す。なくなったら最初のリストへ
  useEffect(() => {
    const index = focusAfterViewRemoval.current;
    if (index === null) return;
    focusAfterViewRemoval.current = null;
    const links =
      viewListRef.current?.querySelectorAll<HTMLElement>(
        "[data-combined-view-link]",
      ) ?? [];
    const target =
      links.length > 0
        ? links[Math.min(index, links.length - 1)]
        : (listRef.current?.querySelector<HTMLElement>("[data-list-link]") ??
          emptyRef.current);
    focusNextAfterRemoval(target);
  }, [removedViewIds]);

  // D-170：Server Component に一覧を読み直させる。並び順の保存の途中なら、終わってから読む
  // （保存の前の並び順が届いて、選んだ並びに戻らないように）
  function refreshAfterSaves() {
    const gen = arrangeCount.current;
    queueIndexSave(() => {
      setRequestedGen(gen);
      router.refresh();
    });
  }

  function handleRemoved(
    list: PackingListSummary,
    index: number,
    reason: RemovedReason,
    from: "card" | "hidden" = "card",
  ) {
    focusAfterRemoval.current = { from, index };
    setRemovedIds((current) => new Set(current).add(list.id));
    // 共通4：この画面で削除できた・抜けたときだけ知らせる。ほかの画面で先に消えていたときは外すだけ。
    // D-260（利用者が選んだ）：項目1件の削除（D-255）と同じく、リスト名と「元に戻す」を5秒出す
    if (reason === "deleted")
      setNotice({
        text: `「${list.title}」を削除しました。`,
        undo: { kind: "delete", list, from },
      });
    if (reason === "left")
      setNotice({
        text: `「${list.title}」から抜けました。`,
        undo: { kind: "leave", list, from },
      });
    // まとめ表示に入れていたリストも外れる（D-124）ので、まとめ表示のカードも読み直す
    refreshAfterSaves();
  }

  // D-260（利用者が選んだ）：削除した・抜けたリストを戻す（API-92・93）。押した瞬間に元の位置へ出し、戻す処理は並び順・ピン留めの
  // 保存と同じ列で送る。戻せなかったら、もう一度一覧から外して理由を出す（自動では送り直さない、D-146 と同じ）
  function handleUndoRemoval({ kind, list, from }: RemovalUndo) {
    setNotice(null);
    setSortError(null);
    setSwipeOpenId(null);
    const gen = ++arrangeCount.current;
    focusAfterUndo.current = { from, listId: list.id };
    setRestoredLists((current) => new Map(current).set(list.id, { list, gen }));
    setRemovedIds((current) => {
      const next = new Set(current);
      next.delete(list.id);
      return next;
    });
    queueIndexSave(async () => {
      try {
        await clientApi<void>(
          kind === "delete"
            ? `/lists/${list.id}/restore`
            : `/lists/${list.id}/membership/restore`,
          { method: "POST" },
        );
        // まとめ表示に入れていたリストも戻る（D-124）ので、まとめ表示のカードも読み直す
        refreshAfterSaves();
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        // 後に同じリストをもう一度戻していれば、そちらを残す
        setRestoredLists((current) => {
          if (current.get(list.id)?.gen !== gen) return current;
          const next = new Map(current);
          next.delete(list.id);
          return next;
        });
        setRemovedIds((current) => new Set(current).add(list.id));
        setSortError(undoErrorMessage(failure));
        if (failure instanceof ApiError && failure.status === 404)
          refreshAfterSaves();
      }
    });
  }

  function handleViewRemoved(
    viewId: number,
    index: number,
    reason: CombinedViewRemovedReason,
  ) {
    focusAfterViewRemoval.current = index;
    setRemovedViewIds((current) => new Set(current).add(viewId));
    if (reason === "deleted") setNotice("まとめ表示を削除しました。");
    refreshAfterSaves();
  }

  function handleDuplicated() {
    setNotice("リストを複製しました。");
    // D-24・D-120・D-170：複製したリストは更新・作成が一番新しいので、読み直すと更新日・作成日の新しい順と
    // 自分で並べた順（まだ並べていないリスト）では一覧の一番上に出る
    refreshAfterSaves();
  }

  // D-170・D-171：選んだ並び（並べた後の一覧）を画面に出し、裏で保存する。保存できなかったら、その操作の前の並びに戻して
  // 理由を出す（後に別の操作をしていれば、そちらを残す）。自動では送り直さない（D-146 と同じ）
  function applyArrangement(
    target: ArrangementTarget,
    sort: ListSort,
    ordered: SortableCard[],
    path: string,
    body: unknown,
  ) {
    const before = target === "lists" ? arranged : arrangedViews;
    const setTarget = target === "lists" ? setArrangement : setViewArrangement;
    const gen = ++arrangeCount.current;
    setSortError(null);
    setTarget({
      gen,
      sort,
      positions: new Map(ordered.map((card) => [card.id, card.sort_order])),
    });
    queueIndexSave(async () => {
      try {
        await clientApi<void>(path, { method: "PUT", body });
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        setTarget((now) => (now?.gen === gen ? before : now));
        setSortError(
          failure instanceof ApiError && failure.status === 422
            ? "並び順を保存できませんでした。画面を読み直してください。"
            : NETWORK_ERROR_MESSAGE,
        );
      }
    });
  }

  // D-218：ピン留め・外すを押したら、すぐ先頭（外したら選んだ並び順の位置）へ動かし、裏で保存する（API-86・87）。
  // 並び順の保存と同じ列で順に送る。保存できなかったら押す前の状態に戻して理由を出す（自動では送り直さない、D-146 と同じ）
  function handlePinChange(list: PackingListSummary, pinned: boolean) {
    setSwipeOpenId(null);
    setSortError(null);
    const gen = ++arrangeCount.current;
    const before = pinChanges.get(list.id);
    setPinChanges((current) => new Map(current).set(list.id, { pinned, gen }));
    queueIndexSave(async () => {
      try {
        await clientApi<void>(`/lists/${list.id}/pin`, {
          method: pinned ? "PUT" : "DELETE",
        });
        // 共通4：保存できてから知らせる
        setNotice(pinned ? "ピン留めしました。" : "ピン留めを外しました。");
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        // 後に同じリストをもう一度押していれば、そちらを残す
        setPinChanges((current) => {
          if (current.get(list.id)?.gen !== gen) return current;
          const next = new Map(current);
          if (before) next.set(list.id, before);
          else next.delete(list.id);
          return next;
        });
        // 共通9：ほかの画面で削除された・メンバーから外されていたら、一覧から外して読み直す（D-43）
        if (failure instanceof ApiError && failure.status === 404) {
          setRemovedIds((current) => new Set(current).add(list.id));
          refreshAfterSaves();
          return;
        }
        setSortError(NETWORK_ERROR_MESSAGE);
      }
    });
  }

  // D-238：非表示・戻すを押したら、すぐカードを動かし、裏で保存する（API-88・89）。確認は出さない。
  // ピン留めと同じ列で順に送り、保存できたら知らせる。保存できなかったら押す前の状態に戻して理由を出す（D-146 と同じ）
  function handleHideChange(
    list: PackingListSummary,
    hidden: boolean,
    index: number,
  ) {
    setSwipeOpenId(null);
    setSortError(null);
    const from = hidden ? "card" : "hidden";
    const container = hidden
      ? listRef.current?.querySelector(`[data-list-card="${list.id}"]`)
      : hiddenRowsRef.current;
    focusAfterHide.current = container?.contains(document.activeElement)
      ? { from, index, listId: list.id }
      : null;
    const gen = ++arrangeCount.current;
    const before = hideChanges.get(list.id);
    setHideChanges((current) => new Map(current).set(list.id, { hidden, gen }));
    queueIndexSave(async () => {
      try {
        await clientApi<void>(`/lists/${list.id}/hidden`, {
          method: hidden ? "PUT" : "DELETE",
        });
        // 共通4：保存できてから知らせる。D-238（AI が決めた）：「元に戻す」は付けない
        setNotice(
          hidden
            ? `「${list.title}」を一覧から非表示にしました。`
            : `「${list.title}」を一覧に戻しました。`,
        );
      } catch (failure) {
        if (redirectIfAuthError(failure)) return;
        // 後に同じリストをもう一度押していれば、そちらを残す
        setHideChanges((current) => {
          if (current.get(list.id)?.gen !== gen) return current;
          const next = new Map(current);
          if (before) next.set(list.id, before);
          else next.delete(list.id);
          return next;
        });
        // 共通9：ほかの画面で削除された・メンバーから外されていたら、一覧から外して読み直す（D-43）
        if (failure instanceof ApiError && failure.status === 404) {
          setRemovedIds((current) => new Set(current).add(list.id));
          refreshAfterSaves();
          return;
        }
        setSortError(NETWORK_ERROR_MESSAGE);
      }
    });
  }

  // D-238：リストを開くとき、「非表示のリスト」を開いていたかを覚える（「←」で戻ったときに開いたままにする）
  function rememberHiddenOpen(event: ReactMouseEvent<HTMLElement>) {
    if (
      event.target instanceof Element &&
      event.target.closest('[data-list-link], a[href^="/lists/"]')
    )
      hiddenOpenOnReturn = hiddenOpen;
  }

  // SC-05-11・D-170：並び順を選んだら、すぐ並べ直す（API-77）
  function handleSortChange(next: ListSort) {
    setSwipeOpenId(null);
    applyArrangement(
      "lists",
      next,
      next === "custom" ? intoCustomOrder(lists) : sortLists(lists, next),
      "/me/list-sort",
      { list_sort: next },
    );
  }

  // SC-05-4・D-170：手動で並べ替えで、カードを動かして離したら、その順を保存する（API-78）。
  // 絞り込んでいるときは、見えているカードどうしの順番だけを入れ替える（D-206）。
  // D-238：非表示のリストも隠れているリストと同じく位置を変えず、API-78 には全部のリストを送る（送らないと位置が消える）
  function handleDragEnd({ active, over }: DragEndEvent) {
    preventClickAfterDrag();
    if (!over || active.id === over.id) return;
    const from = results.findIndex((list) => list.id === active.id);
    const to = results.findIndex((list) => list.id === over.id);
    if (from < 0 || to < 0) return;
    // D-218：ピン留めしたリストとほかのリストの境はまたがない（下の collisionDetection で起きないようにしてある）
    if (results[from].is_pinned !== results[to].is_pinned) return;
    const ordered = withPositions(
      placeReordered(shownLists, arrayMove(results, from, to)),
    );
    applyArrangement("lists", "custom", ordered, "/me/list-order", {
      list_ids: ordered.map((list) => list.id),
    });
  }

  // SC-05-9・D-171：まとめ表示のカードの並び順を選んだら、すぐ並べ直す（API-79）
  function handleViewSortChange(next: ListSort) {
    setSwipeOpenViewId(null);
    applyArrangement(
      "views",
      next,
      next === "custom"
        ? intoCustomOrder(combinedViews)
        : sortLists(combinedViews, next),
      "/me/combined-view-sort",
      { combined_view_sort: next },
    );
  }

  // SC-05-9・D-171：まとめ表示のカードを手動で並べ替えて離したら、その順を保存する（API-80）
  function handleViewDragEnd({ active, over }: DragEndEvent) {
    preventClickAfterDrag();
    if (!over || active.id === over.id) return;
    const from = shownViews.findIndex((view) => view.id === active.id);
    const to = shownViews.findIndex((view) => view.id === over.id);
    if (from < 0 || to < 0) return;
    const ordered = withPositions(arrayMove(shownViews, from, to));
    applyArrangement("views", "custom", ordered, "/me/combined-view-order", {
      combined_view_ids: ordered.map((view) => view.id),
    });
  }

  // D-170：並べ替えられるのは手動で並べ替えのときだけ。絞り込んで1件だけのときは、動かす先がない
  const sortable = listSort === "custom" && results.length >= 2;
  // D-218：手動で並べ替えでは、ピン留めしたリストの中・ほかのリストの中でそれぞれ並べ替え、境をまたいで動かさない。
  // 動かしているカードと同じ側のカードだけを入る先の候補にし、反対側のカードはずらさない
  const pinnedIds = new Set(
    results.filter((list) => list.is_pinned).map((list) => list.id),
  );
  const collisionDetection: CollisionDetection = (args) =>
    closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (container) =>
          pinnedIds.has(Number(container.id)) ===
          pinnedIds.has(Number(args.active.id)),
      ),
    });
  // D-171：まとめ表示のカードも同じ決まり
  const viewSortable = combinedViewSort === "custom" && shownViews.length >= 2;
  const viewSortMenu =
    shownViews.length >= 2 ? (
      // 押せる範囲（44px）は保ったまま、見出しの行の高さを広げない
      <div className="-my-3">
        <ListSortMenu
          sort={combinedViewSort}
          onChange={handleViewSortChange}
          label="まとめ表示の並び順"
        />
      </div>
    ) : null;
  const sortMenu =
    shownLists.length >= 2 ? (
      // 押せる範囲（44px）は保ったまま、見出しの行の高さを広げない
      <div className="-my-3">
        <ListSortMenu sort={listSort} onChange={handleSortChange} />
      </div>
    ) : null;

  const published =
    publicListsSummary.lists_count > 0 ||
    shownLists.some((list) => list.is_owner && list.is_public);

  const searchBar = search.available ? (
    <OwnListSearchBar
      search={search}
      label="自分のリスト"
      onChange={() => setSwipeOpenId(null)}
    />
  ) : null;

  const listCards =
    results.length === 0 ? (
      // D-238（AI が決めた）：非表示のリストだけがあるときは「リストはまだありません。」を出さない
      search.active || hiddenLists.length === 0 ? (
        // 最後の1件を消したときは、ここへカーソルを移す
        <p ref={emptyRef} tabIndex={-1}>
          {search.active
            ? "見つかりませんでした。"
            : "リストはまだありません。"}
        </p>
      ) : null
    ) : (
      // D-170：選んだ並び順で出す。同じ名前のリストも1件ずつ出す
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={collisionDetection}
        modifiers={DRAG_MODIFIERS}
        accessibility={{
          announcements: sortAnnouncements(
            results.map((list) => ({ id: list.id, name: list.title })),
          ),
          screenReaderInstructions: LIST_INSTRUCTIONS,
        }}
        onDragStart={() => setSwipeOpenId(null)}
        onDragEnd={handleDragEnd}
        onDragCancel={preventClickAfterDrag}
      >
        <SortableContext
          items={results.map((list) => list.id)}
          strategy={verticalListSortingStrategy}
        >
          <ul
            ref={listRef}
            className="flex flex-col gap-3"
            onClickCapture={rememberHiddenOpen}
          >
            {results.map((list, index) => (
              <OwnListCard
                key={list.id}
                list={list}
                swipeOpen={swipeOpenId === list.id}
                onSwipeOpenChange={(open) =>
                  setSwipeOpenId((current) =>
                    open ? list.id : current === list.id ? null : current,
                  )
                }
                onRemoved={(reason) => handleRemoved(list, index, reason)}
                onDuplicated={handleDuplicated}
                onPinChange={(pinned) => handlePinChange(list, pinned)}
                onHide={() => handleHideChange(list, true, index)}
                combineChoices={combineChoices}
                combinedLimitReached={combinedLimitReached}
                sortable={sortable}
                showCreatedDate={
                  listSort === "created_newest" || listSort === "created_oldest"
                }
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    );

  // SC-05・D-238：非表示のリストがあるときだけ、リストの一覧の下に出す。検索・カテゴリーにかかわらず全部出す
  const hiddenSection =
    hiddenLists.length > 0 ? (
      <HiddenListsSection
        lists={hiddenLists}
        open={hiddenOpen}
        onOpenChange={setHiddenOpen}
        onRestore={(list, index) => handleHideChange(list, false, index)}
        // D-257：一覧に戻さずに削除・抜ける。知らせ・読み直しはカードと同じ
        onRemoved={(list, index, reason) =>
          handleRemoved(list, index, reason, "hidden")
        }
        swipeOpenId={swipeOpenId}
        onSwipeOpenChange={(listId, open) =>
          setSwipeOpenId((current) =>
            open ? listId : current === listId ? null : current,
          )
        }
        onOpenList={rememberHiddenOpen}
        toggleRef={hiddenToggleRef}
        rowsRef={hiddenRowsRef}
      />
    ) : null;

  return (
    <>
      {shownViews.length > 0 ? (
        <>
          {/* SC-05-9・D-124：まとめ表示があるときだけ、一覧の上に区切りを出す。0件なら今までどおり */}
          <section
            aria-labelledby={combinedHeadingId}
            className="flex flex-col gap-3"
          >
            {/* SC-05-9・D-171：まとめ表示のカードの並び順の切り替えは「まとめ表示」の見出しの右端（リスト一覧とは別に選ぶ） */}
            <div className="flex items-center justify-between gap-3">
              <h2
                id={combinedHeadingId}
                className="text-sm font-medium text-muted"
              >
                まとめ表示
              </h2>
              {viewSortMenu}
            </div>
            <DndContext
              id={viewDndId}
              sensors={sensors}
              collisionDetection={closestCenter}
              modifiers={DRAG_MODIFIERS}
              accessibility={{
                announcements: sortAnnouncements(shownViews),
                screenReaderInstructions: VIEW_INSTRUCTIONS,
              }}
              onDragStart={() => setSwipeOpenViewId(null)}
              onDragEnd={handleViewDragEnd}
              onDragCancel={preventClickAfterDrag}
            >
              <SortableContext
                items={shownViews.map((view) => view.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul ref={viewListRef} className="flex flex-col gap-3">
                  {shownViews.map((view, index) => (
                    <CombinedViewCard
                      key={view.id}
                      view={view}
                      lists={shownLists}
                      uncheckedItemsCount={view.lists.reduce(
                        (total, list) =>
                          total + (uncheckedCountsByListId.get(list.id) ?? 0),
                        0,
                      )}
                      swipeOpen={swipeOpenViewId === view.id}
                      onSwipeOpenChange={(open) =>
                        setSwipeOpenViewId((current) =>
                          open ? view.id : current === view.id ? null : current,
                        )
                      }
                      onRemoved={(reason) =>
                        handleViewRemoved(view.id, index, reason)
                      }
                      onSaved={() => {
                        setNotice("まとめ表示を保存しました。");
                        // D-24・D-171：更新日の新しい順では、変えたまとめ表示が一番上に来る（手動で並べ替えでは位置を変えない）
                        refreshAfterSaves();
                      }}
                      sortable={viewSortable}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          </section>
          <section
            aria-labelledby={listsHeadingId}
            className="flex flex-col gap-3"
          >
            {/* SC-05-11・D-170：並び順の切り替えは「リスト一覧」の見出しの右端 */}
            <div className="flex items-center justify-between gap-3">
              <h2
                id={listsHeadingId}
                className="text-sm font-medium text-muted"
              >
                リスト一覧
              </h2>
              {sortMenu}
            </div>
            {searchBar}
            {listCards}
            {hiddenSection}
          </section>
        </>
      ) : (
        // SC-05-11・D-170：見出しがないときは、一覧の上の右端に置く
        <div className="flex flex-col gap-3">
          {searchBar}
          {sortMenu && <div className="flex justify-end">{sortMenu}</div>}
          {listCards}
          {hiddenSection}
        </div>
      )}

      {/* 一覧の下の入口は「自分の公開リスト」→「公開リストを探す」の順（利用者の指示）。
          説明の行の有無で高さが変わらないよう、2枚を同じ高さの行に並べ、アイコンの位置もそろえる。
          D-209：画面の下の帯を出すときは同じ入口なので出さず、まだ公開していない人を誘うカード（D-204）だけ残す */}
      {(!hasPublicBar || !published) && (
        <div className="grid auto-rows-fr gap-6">
          <MyPublicListsCard
            summary={publicListsSummary}
            // 公開した直後に戻ったときは、覚えた公開の結果（listPublications.ts）で公開済みとして出す
            published={published}
          />
          {!hasPublicBar && children}
        </div>
      )}

      {/* D-177：いちばん下までスクロールしたとき、最後のカードが右下の「＋」に隠れないよう余白をとる。
          通知・エラーが出ている間は、その欄の上に「＋」が浮かぶので、その分も足す。公開リストの帯（D-209）の分も同じ */}
      <div
        aria-hidden="true"
        className={`shrink-0 ${
          hasPublicBar
            ? notice || sortError
              ? "h-36"
              : "h-24"
            : notice || sortError
              ? "h-20"
              : "h-8"
        }`}
      />
      {/* 画面下に固定する入れ物。ふだんは高さを持たず、右下の「＋」（SC-05-3・D-177）だけを浮かべる。
          通知・並び順のエラーと、公開リストの帯（D-209）があるときはその欄を出し、「＋」はその上に浮かぶ（重ねない） */}
      <div
        className={`fixed bottom-0 left-1/2 w-full max-w-[640px] -translate-x-1/2 pb-[env(safe-area-inset-bottom)] ${notice || sortError || (hasPublicBar && !hidesBottom) ? "border-t border-line bg-background sm:border-x" : "pointer-events-none"}`}
      >
        {/* 左スワイプのボタンを開いている間は「＋」を出さない：「＋」の高さにあるカードでは右端の「削除」に重なり、
            「削除」を押したつもりで新しいリストの画面へ移るため（SC-07 の「＋」と同じ、D-269） */}
        {!hidesBottom && swipeOpenId === null && swipeOpenViewId === null && (
          <NewListButton
            limitReached={listLimitReached}
            onLimitReached={() => setNotice("リストは100件までです。")}
          />
        )}
        {/* D-170：並び順を保存できなかった理由。色だけでなく文で伝える */}
        {sortError && (
          <p role="alert" className="px-5 py-3 text-sm text-danger">
            {sortError}
          </p>
        )}
        {notice && (
          // D-191：通知の操作は小さなボタンにし、文の右に並べる（入らなければ次の行）。SC-07 の項目の削除（D-255）と同じ
          <p
            role="status"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm"
          >
            {typeof notice === "string" ? (
              notice
            ) : (
              <>
                {notice.text}
                <button
                  type="button"
                  onClick={() => handleUndoRemoval(notice.undo)}
                  className="btn-outline btn-sm tap-target"
                >
                  元に戻す
                </button>
              </>
            )}
          </p>
        )}
        {hasPublicBar && !hidesBottom && (
          <div
            className={notice || sortError ? "border-t border-line-soft" : ""}
          >
            <PublicListsBar />
          </div>
        )}
      </div>
    </>
  );
}
