"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Icon } from "@/components/Icon";
import { openModal } from "@/components/openModal";
import { RowMenu } from "@/components/RowMenu";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingRows } from "@/components/LoadingRows";
import {
  focusNextAfterRemoval,
  useInputModality,
} from "@/components/menuFocus";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { CheckHistoryDialog } from "@/features/lists/CheckHistoryDialog";
import { HiddenMark } from "@/features/lists/HiddenMark";
import {
  itemAdditionLimitMessage,
  itemErrorMessage,
} from "@/features/lists/itemErrors";
import { waitForItemSaves } from "@/features/lists/itemSaveQueue";
import { flushUnsentChecks } from "@/features/lists/unsentChecks";
import { lastChecked } from "@/features/lists/lastChecked";
import type { ReuseWords } from "@/features/lists/recurring";
import {
  purchaseIntervalLabel,
  RESTOCK_INITIAL,
} from "@/features/lists/restock";
import {
  forgetReuse,
  isReuseUndone,
  reopenedGroupOf,
  UNDO_REUSE_REFUSED_MESSAGE,
  undoableReuse,
  undoReuseBody,
} from "@/features/lists/undoableReuses";
import { useTokyoDay } from "@/features/lists/useTokyoDay";
import { PhotoReadingFlow } from "@/features/photo-reading/PhotoReadingFlow";
import type { TargetList } from "@/features/photo-reading/reviewMarks";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import {
  createRevisionReader,
  readFailed,
  shownCandidates,
  type Loaded,
} from "./panelReads";
import {
  forgetSavedCandidate,
  forgetSavedCandidates,
  lastSavedCandidates,
  rememberSavedGroups,
  rememberSavedItems,
} from "./savedCandidates";
import {
  RECENT_PURCHASES_INITIAL,
  seenCheckedAts,
  withoutFailedChecks,
  hiddenSelections,
  selectedUsualIds,
  usualRows,
  type UsualSelection,
  type UsualShopping,
} from "./usualShopping";
import type {
  BulkAddResult,
  Category,
  GroupingState,
  PackingListItem,
  ReopenedGroup,
  SavedGroup,
  SavedItem,
  UndoReuseResult,
} from "@/types/api";

// V-13：一括追加（API-34）の競合と、入力が正しくないときの文言
const CONFLICT_MESSAGE = "リストが変更されています。読み直してください。";
const CHOOSE_AGAIN_MESSAGE = "追加する項目を選び直してください。";

// D-172・D-270：「お気に入り」（よく使う項目）「グループ」のタブ。くり返し使うリスト（D-286）だけ、左端に「いつもの」を足す。
// 開いたときはいつも左端のタブ
const SAVED_TABS = [
  { key: "items", label: "お気に入り" },
  { key: "groups", label: "グループ" },
] as const;
const USUAL_TAB = { key: "usual", label: "いつもの" } as const;
type SavedTab = (typeof SAVED_TABS)[number]["key"];
type Tab = SavedTab | typeof USUAL_TAB.key;

// D-270（利用者の指示）：候補を外す操作の言葉はタブごとにする。リストの項目を消すのではないので「削除」と呼ばない（D-172）。
// 「いつもの」はチェックの記録から並べるこのリストの項目なので、外す操作を置かない
// 確認のボタン（confirm）は、幅320pxでも「キャンセル」と1行に並ぶ長さにする（お気に入りは「外す」、利用者の指示）
const REMOVE_WORDING: Record<
  SavedTab,
  { label: string; message: (name: string) => string; confirm: string }
> = {
  items: {
    label: "お気に入りから外す",
    message: (name) => `「${name}」をお気に入りから外しますか？`,
    confirm: "外す",
  },
  groups: {
    label: "保存を解除",
    message: (name) => `「${name}」の保存を解除しますか？`,
    confirm: "保存を解除",
  },
};

type Props = {
  listId: number;
  // SC-08-3：候補のカテゴリーの初期値は、このリストのカテゴリー
  listCategoryId: number;
  categories: Category[];
  // D-287：「いつもの」の見出しの言葉（買い物のリストは「買い足し候補」「最近買ったもの」、ほかは「そろそろやること」「最近チェックしたもの」）
  reuseWords: ReuseWords;
  // D-270・D-273・D-278：「いつもの」に並べる、このリストの一度チェックした項目（usualShopping。買い足し候補・定番・最近買ったもの）。
  // くり返し使うリスト（D-286）でなければ null（タブを出さない）
  usual: UsualShopping | null;
  // D-279：リストの上の行（SC-07-30）から開いたとき、行に出している候補が買い足し候補の最初の5件の後ろにあれば true。
  // 「もっと見る（n件）」を押した状態で開き、行に出した候補を押さなくても見られるようにする。ほかは今までと同じ
  showAllRestock?: boolean;
  // D-309：写真の読み取りを使える人に「写真から」（SC-08-9）を出す。まとめ表示（SC-20）では渡さない
  canReadPhoto?: boolean;
  // D-305：開発用の仮の読み取りか
  isFakeAi?: boolean;
  // D-307：写真から足すときに、同じ項目の印を付けるための、このリストの今の中身
  photoTarget: TargetList;
  onClose: () => void;
  // 追加できた持ち物（選んだ順）と、よく使うグループから新しく作ったグループ、チェックを外して戻した持ち物（D-270）。
  // 親は SC-07 に足してパネルを閉じる
  onAdded: (result: BulkAddResult) => void;
  // 写真から読み取った項目を追加できた（API-101、SC-22-10）。親は SC-07 に足してパネルを閉じる（選んでいたものは追加しない）
  onPhotoAdded: (result: BulkAddResult) => void;
  // 写真から追加しようとしたら、このリストの中身が古かった。親が読み直す
  onPhotoOutOfDate: () => void;
  // 409 で読み直した、このリストの最新の持ち物
  onListReloaded: (items: PackingListItem[]) => void;
  // D-283：チェックの履歴を消した後の項目。親が一覧へ反映し、「いつもの」などを出し直す
  onHistoryChanged: (item: PackingListItem) => void;
  // D-283：消そうとした履歴が、ほかの端末・メンバーの操作で変わっていた。親がリストを読み直す
  onHistoryOutOfDate: () => void;
  // D-289：「追加済み」の「取り消す」で、追加する前の状態へ戻した後の項目。親が一覧へ反映する
  onReuseUndone: (item: UndoReuseResult, reopened?: ReopenedGroup) => void;
};

// 外すのを確かめている候補。よく使う項目（API-33）とよく使うグループ（API-41）で送り先が違う
type DeleteTarget = { kind: SavedTab; id: number; name: string };

// SC-08 よく使う項目の選択（SC-07内パネル、F-22）。D-172 で、タブを切り替えてよく使うグループ（F-28）も選べる。
// 開くたびに作り直すので、親は開いている間だけ表示する。
// 自分のリストの内容（SC-07）のチェック済みの表示切替は SC-07 側にあり、開け閉めで消えない
export function SavedItemPanel({
  listId,
  listCategoryId,
  categories,
  reuseWords,
  usual,
  showAllRestock = false,
  canReadPhoto = false,
  isFakeAi = false,
  photoTarget,
  onClose,
  onAdded,
  onPhotoAdded,
  onPhotoOutOfDate,
  onListReloaded,
  onHistoryChanged,
  onHistoryOutOfDate,
  onReuseUndone,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  useInputModality();
  const tabsId = useId();
  const tabs = usual ? [USUAL_TAB, ...SAVED_TABS] : SAVED_TABS;
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    usual: null,
    items: null,
    groups: null,
  });
  const [chosenTab, setTab] = useState<Tab>(tabs[0].key);
  // D-286：開いている間に、所有者が「くり返し使うリスト」をオフにすると「いつもの」がなくなる（共同編集）。
  // そのときは「お気に入り」を出す。選んでいたお気に入り・グループと、入力の途中のものは残す
  const tab: Tab = chosenTab === "usual" && !usual ? "items" : chosenTab;
  const today = useTokyoDay();
  const [categoryId, setCategoryId] = useState(listCategoryId);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [loadedItems, setLoadedItems] = useState<Loaded<SavedItem> | null>(
    null,
  );
  const [loadedGroups, setLoadedGroups] = useState<Loaded<SavedGroup> | null>(
    null,
  );
  // D-298：通信が戻ったときの候補の読み直しか（自動の通信）と、読み直しを始めた読み込み（同じ合図で重ねて送らない）
  const autoReload = useRef(false);
  const autoReloadedKey = useRef<string | null>(null);
  // SC-08-1：一括追加に使う grouping_revision（API-29、D-79）。画面には出さないので、state に持たない
  const [revision] = useState(() =>
    createRevisionReader((userActivity) =>
      clientApi<GroupingState>(`/lists/${listId}/grouping`, {
        userActivity,
      }).then((state) => state.grouping_revision),
    ),
  );
  // 閉じた後に届いた失敗では、画面を動かさない
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  // SC-08-4：選んだ順に持つ。API-34 はこの順で末尾へ追加する（12_手動テスト 37-01）。
  // カテゴリー・タブを切り替えても残すので、違うカテゴリーの候補や項目とグループもまとめて追加できる（D-172）
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
  // D-270：「いつもの」で選んだ、このリストの持ち物（チェックを外して戻す）
  const [usualSelections, setUsualSelections] = useState<UsualSelection[]>([]);
  // D-273・D-278：「最近買ったもの」・買い足し候補の「もっと見る（n件）」を押したか。タブを切り替えても、開いている間は残す
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [restockExpanded, setRestockExpanded] = useState(showAllRestock);
  // D-270：「いつもの」の日付を押して開いた、チェックの履歴（SC-07-28）
  const [historyItem, setHistoryItem] = useState<PackingListItem | null>(null);
  // SC-22：写真から追加。途中で閉じても、ここで選んでいた候補は残る（D-306）
  const [readingPhoto, setReadingPhoto] = useState(false);
  const photoEntrance = useRef<HTMLButtonElement>(null);
  // 中の項目を開いているよく使うグループ。選ぶ操作とは別に持つ（D-172、利用者の指示）
  const [expandedGroupIds, setExpandedGroupIds] = useState<number[]>([]);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  // D-289：「取り消す」を送っている項目
  const [undoingId, setUndoingId] = useState<number | null>(null);
  // D-189：「取り消す」は押すと消えるので、キーボードで押したときだけ、同じ項目の行の選ぶボタンへカーソルを移す
  const focusAfterUndo = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // 「…」のメニューを開いている行（"items-1" のように種類と ID。1行だけ）。D-172（利用者の指示）で「削除」を移した
  const [menuKey, setMenuKey] = useState<string | null>(null);
  // メニュー（RowMenu）は Esc・外を押したときに自分で先に閉じるので、パネルに届くころには「何も開いていない」ように見える。
  // 押した時点で開いていたかを覚えておき、その Esc・外枠ではメニューを閉じるだけにする（D-168 のまとめて追加と同じ）
  const menuOpen = useRef(false);
  const closingMenu = useRef(false);
  useEffect(() => {
    menuOpen.current = menuKey !== null;
  }, [menuKey]);
  useEffect(() => {
    function rememberEscape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") closingMenu.current = menuOpen.current;
    }
    window.addEventListener("keydown", rememberEscape, true);
    return () => window.removeEventListener("keydown", rememberEscape, true);
  }, []);

  const requestKey = `${categoryId}-${reloadCount}`;
  // 今のカテゴリーの読み込みが終わるまで・読み直しに失敗したときは、前に読んだ候補があればそれを出し（D-176、裏で読み直して
  // 入れ替える）、なければ null（読み込み中）か失敗の印
  const remembered = lastSavedCandidates(categoryId);
  const currentItems = shownCandidates(
    loadedItems,
    requestKey,
    remembered?.items,
  );
  const currentGroups = shownCandidates(
    loadedGroups,
    requestKey,
    remembered?.groups,
  );
  // D-298：読めなかった候補がある（前に読んだ候補を出している間の読み直しの失敗も）。通信が戻ったら読み直す
  const candidatesFailed =
    readFailed(loadedItems, requestKey) || readFailed(loadedGroups, requestKey);
  // D-270・D-278：選んだ後にほかのメンバーが先に戻した・買った・消した項目は、選んだものに数えない
  const usualIds = usual ? selectedUsualIds(usual, usualSelections) : [];
  const selectedCount =
    selectedIds.length + selectedGroupIds.length + usualIds.length;

  useEffect(() => {
    openModal(ref.current);
  }, []);

  // Esc・外枠を押したときは「閉じる」と同じ。外す確認・写真の画面を開いているとき・追加の送信中・行のメニューを閉じるときは閉じない
  function closeIfIdle() {
    if (closingMenu.current) {
      closingMenu.current = false;
      return;
    }
    if (
      !deleteTarget &&
      !historyItem &&
      !readingPhoto &&
      !adding &&
      undoingId === null
    ) {
      onClose();
    }
  }
  const backdrop = useBackdropDismiss(closeIfIdle);

  useEffect(() => {
    const id = focusAfterUndo.current;
    if (id === null) return;
    focusAfterUndo.current = null;
    // 「もっと見る」の後ろへ移った行は出ていないので、タブへ移す
    focusNextAfterRemoval(
      panelRef.current?.querySelector<HTMLElement>(
        `[data-usual-item="${id}"] button`,
      ) ?? tabRefs.current.usual,
    );
  }, [usual]);

  // SC-08-1・3：開いたとき・カテゴリーを切り替えたときに、そのカテゴリーの候補を読む（API-31）。
  // D-172：よく使うグループ（API-39）も一緒に読み、タブを切り替えたらすぐ出せるようにする。
  // D-176：読めた候補は覚えておき、次に開いたときにすぐ出す。覚えた候補を出している間に読み直しに失敗したら、
  // 出している候補のままにする（D-148 の使い回しの読み直しと同じ）。
  // D-298：失敗は印だけ付け、何を出すかは shownCandidates が決める。ここでは送り直さない（通信が戻ったときに1回だけ読み直す）
  useEffect(() => {
    let ignore = false;
    // 通信が戻ったときの読み直しは自動の通信なので、ログインの期限を延ばさない（D-36）
    const userActivity = !autoReload.current;
    autoReload.current = false;
    clientApi<SavedItem[]>(`/saved-items?category_id=${categoryId}`, {
      userActivity,
    })
      .then((rows) => {
        if (ignore) return;
        rememberSavedItems(categoryId, rows);
        setLoadedItems({ key: requestKey, rows });
      })
      .catch((failure: unknown) => {
        if (ignore || redirectIfAuthError(failure)) return;
        setLoadedItems({ key: requestKey, failed: true });
      });
    clientApi<SavedGroup[]>(`/saved-groups?category_id=${categoryId}`, {
      userActivity,
    })
      .then((rows) => {
        if (ignore) return;
        rememberSavedGroups(categoryId, rows);
        setLoadedGroups({ key: requestKey, rows });
      })
      .catch((failure: unknown) => {
        if (ignore || redirectIfAuthError(failure)) return;
        setLoadedGroups({ key: requestKey, failed: true });
      });
    return () => {
      ignore = true;
    };
  }, [categoryId, requestKey, redirectIfAuthError]);

  // D-298：開いたとき・通信が戻ったときに版を読めなくても、エラーは出さない（「追加」を押したときに読み直す）
  const afterQuietFailure = useCallback(
    (failure: unknown) => {
      if (closed.current || redirectIfAuthError(failure)) return;
      // リストがほかの画面で削除されていたら、読み直して「ページが見つかりません」にする
      if (failure instanceof ApiError && failure.status === 404) {
        router.refresh();
      }
    },
    [redirectIfAuthError, router],
  );

  // SC-08-1：開いたときに、一括追加に使う最新の grouping_revision を読む（API-29、D-79）。
  // 読めている・読んでいる途中なら送らない（この処理がもう一度動いても、重ねて読まない）
  useEffect(() => {
    if (revision.needsRead()) revision.read(true).catch(afterQuietFailure);
  }, [revision, afterQuietFailure]);

  // D-298：通信が戻ったとき・画面へ戻ったときに、読めていないものだけを読み直す。選んだものは変えず、追加もしない。
  // 合図1回につき1回だけ送り、失敗しても自分では送り直さない。読んでいる途中のものは重ねて送らない
  useEffect(() => {
    function rereadFailed() {
      if (document.visibilityState !== "visible") return;
      if (revision.needsRead()) revision.read(false).catch(afterQuietFailure);
      if (candidatesFailed && autoReloadedKey.current !== requestKey) {
        autoReloadedKey.current = requestKey;
        autoReload.current = true;
        setReloadCount((count) => count + 1);
      }
    }
    window.addEventListener("online", rereadFailed);
    document.addEventListener("visibilitychange", rereadFailed);
    return () => {
      window.removeEventListener("online", rereadFailed);
      document.removeEventListener("visibilitychange", rereadFailed);
    };
  }, [revision, afterQuietFailure, candidatesFailed, requestKey]);

  function toggle(kind: SavedTab, id: number) {
    setAddError(null);
    const update = (selected: number[]) =>
      selected.includes(id)
        ? selected.filter((selectedId) => selectedId !== id)
        : [...selected, id];
    if (kind === "items") setSelectedIds(update);
    else setSelectedGroupIds(update);
  }

  function toggleUsual(item: PackingListItem) {
    setAddError(null);
    const others = usualSelections.filter(({ id }) => id !== item.id);
    setUsualSelections(
      usualIds.includes(item.id)
        ? others
        : [
            ...others,
            {
              id: item.id,
              lastCheckedAt: item.last_checked_at,
              hidden: item.is_hidden,
              restock: usual?.restock.includes(item) ?? false,
            },
          ],
    );
  }

  function toggleExpanded(id: number) {
    setExpandedGroupIds((expanded) =>
      expanded.includes(id)
        ? expanded.filter((expandedId) => expandedId !== id)
        : [...expanded, id],
    );
  }

  function removeCandidate({ kind, id }: DeleteTarget) {
    // D-176：覚えた候補からも外す（覚えた候補を出している間に外したときも、次に開いたときも出さない）
    forgetSavedCandidate(kind, id);
    if (kind === "items") {
      setLoadedItems((previous) => withoutRow(previous, id));
      setSelectedIds((selected) => selected.filter((value) => value !== id));
    } else {
      setLoadedGroups((previous) => withoutRow(previous, id));
      setSelectedGroupIds((selected) =>
        selected.filter((value) => value !== id),
      );
    }
  }

  // D-172：左右の矢印キーでもタブを切り替え（端からは反対の端へ）、切り替えた先のタブへカーソルを移す
  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.findIndex(({ key }) => key === tab);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(index + step + tabs.length) % tabs.length].key;
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  // SC-08-6：409 のときは最新の状態を読み直して表示する。新しい revision で自動では送り直さない。
  // D-298：読み直せなかったら古い版のままにする（次の「追加」がもう一度 409 になり、そこで読み直す）
  async function reloadAfterConflict() {
    try {
      const state = await clientApi<GroupingState>(`/lists/${listId}/grouping`);
      revision.set(state.grouping_revision);
      onListReloaded(state.items);
    } catch (failure) {
      redirectIfAuthError(failure);
    }
  }

  // SC-08-6：選んだ候補（項目とグループ）をまとめて追加する（API-34）。送信中は押せない
  async function handleAdd() {
    if (adding || selectedCount === 0) return;

    setAdding(true);
    setAddError(null);
    try {
      // D-146：チェックは押した順に裏で送るので、付けたばかりのチェックを送り終えてから外す（後から届いて付け直さないように）。
      // D-302：通信できなくて送っていないチェックも、先に送ってみる
      if (usualIds.length > 0) {
        flushUnsentChecks(listId);
        await waitForItemSaves(listId);
      }
      // D-280：付けたばかりのチェックが保存できなかった項目は、画面でも外れた（「追加済み」になる）ので送らない。
      // ほかに送るものがなければ、パネルを開いたままにする（理由は SC-07 の画面下に出ている）
      const itemIds = withoutFailedChecks(usualSelections, usualIds);
      if (
        itemIds.length === 0 &&
        selectedIds.length === 0 &&
        selectedGroupIds.length === 0
      ) {
        return;
      }
      // D-298：版が読めていなければ（開いたときに通信できなかった・まだ読んでいる）、読んでから送る。
      // 読めなければ送らずにエラーを出し、選んだものは残す
      const baseRevision = revision.known() ?? (await revision.read(true));
      const result = await clientApi<BulkAddResult>(
        `/lists/${listId}/items/bulk`,
        {
          method: "POST",
          body: {
            saved_item_ids: selectedIds,
            saved_group_ids: selectedGroupIds,
            // D-270：「いつもの」で選んだ項目は、新しく作らずにチェックを外して戻す
            // D-280：選んだときに見ていた前回のチェックも送る（その後に買われていた項目は、Laravel が戻さない）
            // D-285・D-293：隠した項目として選んだものは、再表示もする
            ...(itemIds.length > 0 && {
              item_ids: itemIds,
              item_last_checked_ats: seenCheckedAts(usualSelections, itemIds),
              unhide_item_ids: hiddenSelections(usualSelections, itemIds),
            }),
            base_revision: baseRevision,
          },
        },
      );
      onAdded(result);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;

      if (!(failure instanceof ApiError)) {
        setAddError(NETWORK_ERROR_MESSAGE);
      } else if (failure.status === 404) {
        router.refresh();
      } else if (failure.code === "grouping_conflict") {
        setAddError(CONFLICT_MESSAGE);
        await reloadAfterConflict();
      } else if (failure.code === "validation_error" && failure.errors._form) {
        // D-172：グループが20個を超えるときは、選んだまま理由を出す（選び直してもらう）
        setAddError(failure.errors._form[0] ?? failure.message);
      } else if (failure.code === "validation_error") {
        // ほかの画面で候補が削除されたときなど。選び直してもらうため、選択を外して候補を読み直す
        setAddError(CHOOSE_AGAIN_MESSAGE);
        setSelectedIds([]);
        setSelectedGroupIds([]);
        setUsualSelections([]);
        // D-176：覚えた候補は古いので捨て、読み込みを待って最新の候補を出す
        forgetSavedCandidates();
        setReloadCount((count) => count + 1);
      } else {
        // D-97：安全上限・回数制限では1件も追加されないので、選んだまま理由を出す
        setAddError(itemAdditionLimitMessage(failure) ?? NETWORK_ERROR_MESSAGE);
      }
    } finally {
      setAdding(false);
    }
  }

  // D-289（利用者が案から選んだ）：「追加済み」の行の「取り消す」。画面下の「元に戻す」（D-271）と同じく、チェックの履歴を
  // 増やさずに追加する前の状態（チェック済み・隠した状態）へ戻す。保存できてから行を変え、できなかった理由はこのパネルの下に出す
  async function handleUndoReuse(item: PackingListItem) {
    const reused = undoableReuse(item);
    if (!reused || undoingId !== null || adding) return;

    setUndoingId(item.id);
    setAddError(null);
    try {
      // D-302：通信できなくて送っていないチェックがあれば、先に送ってみる
      flushUnsentChecks(listId);
      await waitForItemSaves(listId);
      const reopened = reopenedGroupOf(item, reused);
      const saved = await clientApi<UndoReuseResult>(`/items/${item.id}`, {
        method: "PATCH",
        body: undoReuseBody(reused, reopened),
      });
      forgetReuse(item.id);
      focusAfterUndo.current = item.id;
      onReuseUndone(saved, reopened);
      if (!isReuseUndone(saved, reused)) {
        setAddError(UNDO_REUSE_REFUSED_MESSAGE);
      }
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      if (failure instanceof ApiError && failure.status === 404) {
        router.refresh();
        return;
      }
      setAddError(itemErrorMessage(failure));
    } finally {
      setUndoingId(null);
    }
  }

  // SC-08-7：行の「…」の「お気に入りから外す」「保存を解除」。確認してから完全に削除する（項目は API-33、グループは API-41）。
  // 追加済みの持ち物・グループは残る（D-66・D-102）
  async function handleDelete() {
    if (!deleteTarget) return;

    setDeleting(true);
    setDeleteError(null);
    const path = deleteTarget.kind === "items" ? "saved-items" : "saved-groups";
    try {
      await clientApi<void>(`/${path}/${deleteTarget.id}`, {
        method: "DELETE",
      });
      removeCandidate(deleteTarget);
      setDeleteTarget(null);
    } catch (failure) {
      if (redirectIfAuthError(failure)) return;
      // ほかの画面で先に削除されていたら、消えたものとして一覧から外す
      if (failure instanceof ApiError && failure.status === 404) {
        removeCandidate(deleteTarget);
        setDeleteTarget(null);
        return;
      }
      setDeleteError(NETWORK_ERROR_MESSAGE);
    } finally {
      setDeleting(false);
    }
  }

  const current =
    tab === "items" ? currentItems : tab === "groups" ? currentGroups : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="saved-item-panel-heading"
      onCancel={(event) => {
        event.preventDefault();
        closeIfIdle();
      }}
      {...backdrop}
      // 行のメニューを開いたまま外枠を押したときは、メニューを閉じるだけにする（Esc は rememberEscape）
      onPointerDownCapture={() => {
        closingMenu.current = menuOpen.current;
      }}
      // 利用者の指示：スマホ幅（640px未満）は親指で選びやすいよう画面の下から出し、
      // 640px以上はほかのダイアログと同じく中央に出す（640pxはSC-09の2列と同じ境目、D-73）
      className="mx-auto mt-auto mb-0 max-h-[calc(100dvh-2rem)] w-full max-w-[640px] rounded-t-3xl bg-background p-0 text-foreground backdrop:bg-overlay/50 sm:my-auto sm:max-w-lg sm:rounded-2xl short:overflow-y-auto short:overscroll-contain"
    >
      {/* D-73（利用者の指示）：候補の件数や応答待ち・タブの切り替えで、パネルと下の操作が上下に動かないようにする。
          D-276（利用者の指示）：高さは画面に合わせて広げ、一度に見える候補を増やす（512pxまでの固定をやめた）。
          画面の下から出すスマホ幅は、上を16px空けて画面の高さいっぱい（「タグを選択」と同じ。利用者の指示）、
          中央に出す640px以上は85%で720pxまで。
          見出し・タブ・下の「追加」は動かさず、一覧だけを動かす。
          低い画面（short:、スマホの横向きなど）は候補の場所がなくなるので、高さを決めずにダイアログ全体を動かす（利用者の指示） */}
      <div className="flex h-[calc(100dvh-2rem)] flex-col gap-4 px-5 py-5 sm:h-[min(85dvh,45rem)] short:h-auto">
        {/* SC-08-2・D-270（利用者の指示）：見出しは「選んで追加」。閉じても追加しない */}
        <div className="flex shrink-0 items-center justify-between gap-3">
          <h2 id="saved-item-panel-heading" className="text-lg font-bold">
            選んで追加
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            {/* SC-08-9・D-306：SC-07 の下の帯の「選んで追加」と同じ丸い形 */}
            {canReadPhoto && (
              <button
                ref={photoEntrance}
                type="button"
                onClick={() => setReadingPhoto(true)}
                disabled={adding}
                className="tap-target flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-sm whitespace-nowrap press hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
              >
                <Icon name="camera" className="size-4 text-brand" />
                写真から
              </button>
            )}
            {/* 利用者の指示：見出しの横をすっきりさせるため、文字ではなく右上の ✕ にする。読み上げでは「閉じる」 */}
            <button
              type="button"
              aria-label="閉じる"
              onClick={onClose}
              disabled={adding}
              className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted press hover:bg-sunken disabled:opacity-50"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>

        {/* D-172：「お気に入り」「グループ」のタブ。見た目は公開リストの並び順（SC-10-9）の切り替えと同じ。
              押せる高さは44px（D-73）。選んでいる方は色だけでなく太字でも示す。
              D-270：3つ並べても文字は折り返さない（幅320pxでは長い「お気に入り」だけ少し広くなる） */}
        <div
          role="tablist"
          aria-label="候補の種類"
          className="flex shrink-0 gap-1 rounded-xl border border-line bg-sunken p-1"
        >
          {tabs.map(({ key, label }) => {
            const selected = key === tab;
            return (
              <button
                key={key}
                ref={(element) => {
                  tabRefs.current[key] = element;
                }}
                type="button"
                role="tab"
                id={`${tabsId}-${key}`}
                aria-selected={selected}
                aria-controls={`${tabsId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(key)}
                onKeyDown={handleTabKeyDown}
                className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  selected
                    ? "bg-brand font-bold text-white"
                    : "text-muted press-soft hover:bg-brand-soft hover:text-brand-deep"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* SC-08-3：候補のカテゴリーだけを切り替える。リスト自体のカテゴリーは変えない。項目とグループの両方に効く。
            D-270：「いつもの」はこのリストの項目なので、カテゴリーの切り替えを出さない */}
        <div className={tab === "usual" ? "hidden" : "contents"}>
          <CategoryPicker
            id="saved-item-category"
            label="カテゴリー"
            options={categories.map((category) => ({
              value: category.id,
              label: category.name,
            }))}
            value={categoryId}
            onChange={setCategoryId}
            onOpenChange={setCategoryPickerOpen}
          />
        </div>

        {/* カテゴリーを選んでいる間は、その一覧に場所を譲る。選んだ候補（選択件数）はそのまま残る。
            利用者の指示：スクロールの線が右端の日付・「…」に重ならないよう、一覧の枠だけを右へ16px広げる（中の幅は変えない） */}
        <div
          ref={panelRef}
          id={`${tabsId}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-${tab}`}
          aria-busy={tab !== "usual" && current === null}
          className={
            categoryPickerOpen && tab !== "usual"
              ? "hidden"
              : "-mr-4 min-h-0 flex-1 overflow-y-auto pr-4 short:flex-none short:overflow-visible"
          }
        >
          {usual && tab === "usual" ? (
            <UsualList
              usual={usual}
              words={reuseWords}
              restockExpanded={restockExpanded}
              onExpandRestock={() => setRestockExpanded(true)}
              recentExpanded={recentExpanded}
              onExpandRecent={() => setRecentExpanded(true)}
              today={today}
              selectedIds={usualIds}
              onToggle={toggleUsual}
              onOpenHistory={setHistoryItem}
              undoingId={undoingId}
              onUndoReuse={(item) => void handleUndoReuse(item)}
            />
          ) : current === null ? (
            <LoadingRows rows={4} withSelection />
          ) : "failed" in current ? (
            // D-298：出せる候補がないときだけ出す。開いただけなので赤いエラーにしない。通信が戻ると自分で読み直し、手でも読み直せる
            <div className="flex flex-col gap-2">
              <p role="status" className="text-muted">
                候補を読み込めませんでした。
              </p>
              <button
                type="button"
                onClick={() => setReloadCount((count) => count + 1)}
                className="self-start btn-outline btn-sm"
              >
                もう一度読み込む
              </button>
            </div>
          ) : current.rows.length === 0 ? (
            // SC-08-5
            <p>このカテゴリーの候補はありません。</p>
          ) : (
            // SC-08-4：新しく保存した順（D-72・D-102）。項目は行を押すと選択・解除し、グループは左の印で選ぶ。
            // 選ぶ印は、持ち物の完了チェック（四角）と違う丸い印で示す。外す操作は両方のタブとも行の「…」の中（D-172）
            <ul className="flex flex-col">
              {tab === "items"
                ? currentItems &&
                  "rows" in currentItems &&
                  currentItems.rows.map((savedItem) => (
                    <CandidateRow
                      key={savedItem.id}
                      name={savedItem.name}
                      selected={selectedIds.includes(savedItem.id)}
                      onToggle={() => toggle("items", savedItem.id)}
                      menuOpen={menuKey === `items-${savedItem.id}`}
                      onMenuOpenChange={(open) =>
                        setMenuKey(open ? `items-${savedItem.id}` : null)
                      }
                      onUnregister={() => {
                        setDeleteError(null);
                        setDeleteTarget({
                          kind: "items",
                          id: savedItem.id,
                          name: savedItem.name,
                        });
                      }}
                    />
                  ))
                : currentGroups &&
                  "rows" in currentGroups &&
                  currentGroups.rows.map((savedGroup) => (
                    <GroupCandidateRow
                      key={savedGroup.id}
                      savedGroup={savedGroup}
                      selected={selectedGroupIds.includes(savedGroup.id)}
                      expanded={expandedGroupIds.includes(savedGroup.id)}
                      onToggle={() => toggle("groups", savedGroup.id)}
                      onToggleExpanded={() => toggleExpanded(savedGroup.id)}
                      menuOpen={menuKey === `groups-${savedGroup.id}`}
                      onMenuOpenChange={(open) =>
                        setMenuKey(open ? `groups-${savedGroup.id}` : null)
                      }
                      onUnregister={() => {
                        setDeleteError(null);
                        setDeleteTarget({
                          kind: "groups",
                          id: savedGroup.id,
                          name: savedGroup.name,
                        });
                      }}
                    />
                  ))}
            </ul>
          )}
        </div>

        {/* SC-08-6：選択件数（項目とグループの合計）と「追加」。1件以上選ぶと押せる（低い画面では候補の後ろに置き、ダイアログを動かして押す）。
            D-298：版（grouping_revision）が読めていなくても押せる（押したときに読む） */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-line pt-3">
          {addError && (
            <p role="alert" className="text-sm text-danger">
              {addError}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p role="status" className="text-sm text-muted">
              {selectedCount}件選択中
            </p>
            <button
              type="button"
              onClick={() => void handleAdd()}
              disabled={selectedCount === 0 || adding}
              className="btn-primary"
            >
              追加
            </button>
          </div>
        </div>
      </div>

      {historyItem && (
        <CheckHistoryDialog
          key={historyItem.id}
          listId={listId}
          itemId={historyItem.id}
          itemName={historyItem.name}
          intervalDays={
            (usual ? usualRows(usual) : []).find(
              (item) => item.id === historyItem.id,
            )?.purchase_interval_days
          }
          onChanged={onHistoryChanged}
          onOutOfDate={onHistoryOutOfDate}
          onClose={() => setHistoryItem(null)}
        />
      )}

      {readingPhoto && (
        <PhotoReadingFlow
          title="写真から追加"
          entrance={photoEntrance}
          isFakeAi={isFakeAi}
          target={{
            kind: "existing",
            list: photoTarget,
            onAdded: onPhotoAdded,
            onOutOfDate: onPhotoOutOfDate,
          }}
          onClose={() => setReadingPhoto(false)}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? REMOVE_WORDING[deleteTarget.kind].label : ""}
        message={
          deleteTarget
            ? REMOVE_WORDING[deleteTarget.kind].message(deleteTarget.name)
            : ""
        }
        confirmLabel={
          deleteTarget ? REMOVE_WORDING[deleteTarget.kind].confirm : ""
        }
        cancelLabel="キャンセル"
        busy={deleting}
        destructive
        error={deleteError}
        onConfirm={() => void handleDelete()}
        // D-189（利用者の指示）：「キャンセル」（Esc・外枠も同じ）では、その行の「…」を開き直す
        onCancel={() => {
          if (deleteTarget)
            setMenuKey(`${deleteTarget.kind}-${deleteTarget.id}`);
          setDeleteTarget(null);
        }}
      />
    </dialog>
  );
}

// 削除した候補を、読み込んだ一覧から外す
function withoutRow<T extends { id: number }>(
  loaded: Loaded<T> | null,
  id: number,
): Loaded<T> | null {
  return loaded && "rows" in loaded
    ? { ...loaded, rows: loaded.rows.filter((row) => row.id !== id) }
    : loaded;
}

// 行の「…」のメニュー（SC-07 の項目・見出しと同じ RowMenu、D-168）。中は外す操作だけ（D-172、利用者の指示）。
// 言葉はタブごと（REMOVE_WORDING、D-270）。元に戻せないので赤い文字
type RowMenuProps = {
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onUnregister: () => void;
};

function UnregisterMenu({
  kind,
  name,
  menuOpen,
  onMenuOpenChange,
  onUnregister,
}: RowMenuProps & { kind: SavedTab; name: string }) {
  return (
    <RowMenu
      label={`${name}の操作`}
      open={menuOpen}
      onOpenChange={onMenuOpenChange}
      items={[
        {
          key: "unregister",
          label: REMOVE_WORDING[kind].label,
          icon: "trash",
          danger: true,
          onSelect: onUnregister,
        },
      ]}
    />
  );
}

type CandidateRowProps = RowMenuProps & {
  name: string;
  selected: boolean;
  onToggle: () => void;
};

// SC-08-4：よく使う項目の候補の行。行を押すと選択・解除する
function CandidateRow({
  name,
  selected,
  onToggle,
  ...menu
}: CandidateRowProps) {
  return (
    <li className="flex items-center gap-1 border-b border-line-soft">
      {/* 行の余白も押せるよう、上下の余白はボタンの中に持たせ、高さを44px以上にする */}
      <button
        type="button"
        aria-pressed={selected}
        onClick={onToggle}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 text-left"
      >
        <SelectMark selected={selected} />
        <span className="min-w-0 flex-1 wrap-break-word">{name}</span>
        {selected && (
          <span className="shrink-0 text-xs text-muted">選択中</span>
        )}
      </button>
      <UnregisterMenu kind="items" name={name} {...menu} />
    </li>
  );
}

type GroupCandidateRowProps = RowMenuProps & {
  savedGroup: SavedGroup;
  selected: boolean;
  expanded: boolean;
  onToggle: () => void;
  onToggleExpanded: () => void;
};

// SC-08-4（D-172、利用者の指示）：よく使うグループの候補の行。初めは名前と中の件数だけを出し、
// 名前か右端の矢印を押すと中の項目を箇条書きで開く（見るだけ。直すのはグループ整理などの今の画面）。
// 開く・たたむ操作と、追加するものを選ぶ操作（左の印）は分ける
function GroupCandidateRow({
  savedGroup,
  selected,
  expanded,
  onToggle,
  onToggleExpanded,
  ...menu
}: GroupCandidateRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const contentId = useId();
  const { name, items } = savedGroup;
  // グループ整理（SC-09）で保存したもの・今までに保存したものは中が空なので、開く操作を出さない
  const expandable = items.length > 0;

  function handleToggleExpanded() {
    onToggleExpanded();
    // 開いた中の項目がパネルの下に隠れないよう、行の下端まで見せる。描いた後に測る
    if (!expanded) requestAnimationFrame(() => revealInPanel(row.current));
  }

  // 中の項目の件数。名前の幅を狭めないよう名前の下に出す
  const summary = (
    <>
      <span className="max-w-full wrap-break-word">{name}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        {items.length}件
      </span>
    </>
  );
  const summaryClass =
    "flex min-h-11 min-w-0 flex-1 flex-col items-start justify-center gap-0.5 py-2 text-left";

  return (
    <li ref={row} className="border-b border-line-soft">
      <div className="flex items-center">
        {/* 押せる範囲は44px四方にし、印は項目の行と同じく左端に置く（D-73） */}
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`${name}を選ぶ`}
          onClick={onToggle}
          className="flex min-h-11 w-11 shrink-0 items-center"
        >
          <SelectMark selected={selected} />
        </button>
        {expandable ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? contentId : undefined}
            onClick={handleToggleExpanded}
            className={summaryClass}
          >
            {summary}
          </button>
        ) : (
          <div className={summaryClass}>{summary}</div>
        )}
        {/* SC-07 のグループの見出しと同じく、「…」をたたむ矢印の左に置く */}
        <UnregisterMenu kind="groups" name={name} {...menu} />
        {/* SC-07 のグループの見出し（D-110）と同じ矢印：たたんでいるときは右向き、開くと下向き。
              D-270（利用者の指示）：開けない行（中が空）は矢印の分を空けず、「…」を右端に置く */}
        {expandable && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={expanded ? contentId : undefined}
            aria-label={expanded ? `${name}の中をたたむ` : `${name}の中を見る`}
            onClick={handleToggleExpanded}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-brand press-soft hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Icon
              name="chevron"
              className={`size-5 transition-transform duration-200 ${expanded ? "" : "-rotate-90"}`}
            />
          </button>
        )}
      </div>
      {expanded && (
        // 利用者の指示：中の項目は箇条書きにする。見るだけなので押せるものは置かず、
        // 生成りの枠にまとめて行の操作と見分ける。枠の左端は名前の左端にそろえる
        <ul
          id={contentId}
          aria-label={`${name}の中の項目`}
          className="mr-2 mb-3 ml-11 flex flex-col gap-1.5 rounded-xl bg-canvas px-3 py-2.5 text-sm"
        >
          {items.map((itemName, index) => (
            // 同じ名前の項目もあるので、保存した順の位置で見分ける
            <li key={index} className="flex items-start gap-2.5">
              {/* 点は1行目の高さの真ん中に置く（長い名前は折り返す） */}
              <span
                aria-hidden="true"
                className="flex h-5 shrink-0 items-center"
              >
                <span className="size-1.5 rounded-full bg-brand/60" />
              </span>
              <span className="min-w-0 flex-1 wrap-break-word">{itemName}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

type UsualListProps = {
  usual: UsualShopping;
  words: ReuseWords;
  restockExpanded: boolean;
  onExpandRestock: () => void;
  recentExpanded: boolean;
  onExpandRecent: () => void;
  // 日本時間の今日（useTokyoDay）。前回のチェックを「今日」「n日前」で出す
  today: string;
  selectedIds: number[];
  onToggle: (item: PackingListItem) => void;
  onOpenHistory: (item: PackingListItem) => void;
  // D-289：「取り消す」を送っている項目
  undoingId: number | null;
  onUndoReuse: (item: PackingListItem) => void;
};

// D-270（利用者が案から選んだ）：「いつもの」。このリストで2回以上チェックした項目を、リストと同じ順に
// グループ名の小さな見出しで並べる（未分類は最後に、グループの間と同じすき間で分ける。線は引かない、利用者の指示）。
// チェック済みの項目は行を押して選び、「追加」でチェックを外して戻す。今チェックが外れている項目は今日のリストに
// あるので、「追加済み」として選べない形で出す（家族が先に戻したと分かるように）。
// D-284：見分けのつかない同じ項目は1行にまとまって届く（usualShopping）。今日のリストに同じ項目があれば「追加済み」。
// D-285（利用者の指示）：隠した項目（隠したグループの中の項目も、D-293）も並べ、名前の後ろに目に斜線の印を添える。選んで「追加」すると、
// 再表示して今日のリストへ戻す（チェック済みならチェックも外す）。
// D-278（利用者の指示）：その上に「買い足し候補」。そろそろ買う時期の項目を、前回と普段の間隔を添えて出す。自動では選ばない。
// D-273（利用者が案から選んだ）：下に「最近買ったもの」。1回だけチェックした項目を、前回のチェックが新しい順に並べる。
// D-287（利用者の指示）：買い物以外のリストでは、見出しを「そろそろやること」「最近チェックしたもの」にする（words）。
// どちらも、はじめは5件で「もっと見る（n件）」で残り（20件まで）を出す。項目がなければ見出しも出さない
function UsualList({
  usual: { restock, sections, recent, addedIds, groupNames },
  words,
  restockExpanded,
  onExpandRestock,
  recentExpanded,
  onExpandRecent,
  today,
  selectedIds,
  onToggle,
  onOpenHistory,
  undoingId,
  onUndoReuse,
}: UsualListProps) {
  if (restock.length === 0 && sections.length === 0 && recent.length === 0) {
    return <p>チェックした項目がここに並びます。</p>;
  }
  const row = (item: PackingListItem, intervalDays: number | null = null) => (
    <UsualRow
      key={item.id}
      item={item}
      added={addedIds.has(item.id)}
      groupName={groupNames.get(item.id) ?? null}
      lastChecked={lastChecked(item.last_checked_at, today)}
      intervalDays={intervalDays}
      selected={selectedIds.includes(item.id)}
      onToggle={() => onToggle(item)}
      onOpenHistory={() => onOpenHistory(item)}
      undoing={undoingId === item.id}
      onUndoReuse={undoableReuse(item) ? () => onUndoReuse(item) : null}
    />
  );
  return (
    <>
      {restock.length > 0 && (
        <LimitedSection
          heading={words.restockHeading}
          items={restock}
          initial={RESTOCK_INITIAL}
          expanded={restockExpanded}
          onExpand={onExpandRestock}
          renderRow={(item) => row(item, item.purchase_interval_days)}
        />
      )}
      {sections.length > 0 && (
        <div className={restock.length > 0 ? "pt-6" : undefined}>
          {sections.map((section, index) => (
            <section
              key={section.key}
              aria-label={section.name ?? undefined}
              className={
                section.name === null && index > 0 ? "pt-3" : undefined
              }
            >
              {section.name !== null && (
                <h3
                  className={`pb-1 text-sm font-bold text-muted wrap-break-word ${index === 0 ? "" : "pt-3"}`}
                >
                  {section.name}
                </h3>
              )}
              <ul className="flex flex-col">
                {section.items.map((item) => row(item))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {recent.length > 0 && (
        <LimitedSection
          heading={words.recentHeading}
          items={recent}
          initial={RECENT_PURCHASES_INITIAL}
          expanded={recentExpanded}
          onExpand={onExpandRecent}
          renderRow={(item) => row(item)}
          className={
            restock.length > 0 || sections.length > 0 ? "pt-6" : undefined
          }
        />
      )}
    </>
  );
}

type LimitedSectionProps = {
  heading: string;
  items: PackingListItem[];
  // 「もっと見る（n件）」を押すまでに出す件数
  initial: number;
  expanded: boolean;
  onExpand: () => void;
  renderRow: (item: PackingListItem) => ReactNode;
  className?: string;
};

// D-273・D-278：「いつもの」の中の、見出しと「もっと見る（n件）」のある一覧（買い足し候補・最近買ったもの）。たたむ操作は置かない
function LimitedSection({
  heading,
  items,
  initial,
  expanded,
  onExpand,
  renderRow,
  className,
}: LimitedSectionProps) {
  useInputModality();
  const headingId = useId();
  const list = useRef<HTMLUListElement>(null);
  // キーボードで「もっと見る（n件）」を押したときは、押したボタンが消えるので、出てきた最初の行へカーソルを移す
  const focusRevealed = useRef(false);
  useEffect(() => {
    if (!expanded || !focusRevealed.current) return;
    focusRevealed.current = false;
    focusNextAfterRemoval(
      list.current?.children[initial]?.querySelector("button"),
    );
  }, [expanded, initial]);

  const shown = expanded ? items : items.slice(0, initial);
  return (
    <section aria-labelledby={headingId} className={className}>
      <h3 id={headingId} className="pb-1 font-bold">
        {heading}
      </h3>
      <ul ref={list} className="flex flex-col">
        {shown.map(renderRow)}
      </ul>
      {/* 利用者が案から選んだ：枠のボタンにせず、行と同じ高さ・横いっぱいの中央に「もっと見る（残りの件数）」と矢印を置き、一覧が続いていると分かる形にする */}
      {shown.length < items.length && (
        <button
          type="button"
          onClick={() => {
            focusRevealed.current = true;
            onExpand();
          }}
          className="flex min-h-11 w-full items-center justify-center gap-0.5 rounded-lg text-sm text-muted press hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          <span>もっと見る（{items.length - shown.length}件）</span>
          <Icon name="chevron" className="size-4" />
        </button>
      )}
    </section>
  );
}

type UsualRowProps = {
  item: PackingListItem;
  // 今日のリストにある（この項目か、見分けのつかない同じ項目のチェックが外れている、D-284）
  added: boolean;
  // D-284：名前もメモも同じ行を見分けるためのグループ名。見出しのない並びで、要るときだけ届く
  groupName: string | null;
  lastChecked: string | null;
  // D-278：買い足し候補の行だけ、前回の下に「約4日ごと」を出す
  intervalDays: number | null;
  selected: boolean;
  onToggle: () => void;
  onOpenHistory: () => void;
  undoing: boolean;
  // D-289：追加を取り消せる項目だけ（undoableReuse）。ほかは null
  onUndoReuse: (() => void) | null;
};

// D-270：「いつもの」の1行。選ぶ印・名前（メモがあれば下に1行。見分けに要るときはグループ名も）と、右端に前回のチェック。
// D-285：隠した項目は、名前の後ろに下の帯の「隠した項目・グループ」と同じ目に斜線の印を小さく出す（読み上げは「（隠した項目）」）。
// 前回の日付は SC-07 の行と同じく押すとチェックの履歴を開く（押せる範囲は44px四方、D-249）。選ぶ操作とは分ける。
// D-289：このアプリを開いている間に「選んで追加」から追加した項目は、「追加済み」の横に「取り消す」を出す
function UsualRow({
  item,
  added,
  groupName,
  lastChecked: lastCheckedLabel,
  intervalDays,
  selected,
  onToggle,
  onOpenHistory,
  undoing,
  onUndoReuse,
}: UsualRowProps) {
  const intervalLabel =
    intervalDays === null ? null : purchaseIntervalLabel(intervalDays);
  const label = (
    <span
      className={`flex min-w-0 flex-col ${onUndoReuse ? "grow" : "flex-1"}`}
    >
      <span className={`wrap-break-word ${added ? "text-muted" : ""}`}>
        {item.name}
        {item.is_hidden && <HiddenMark />}
      </span>
      {item.memo !== null && (
        <span className="line-clamp-1 text-xs text-muted">{item.memo}</span>
      )}
      {groupName !== null && (
        <span className="line-clamp-1 text-xs text-muted">{groupName}</span>
      )}
    </span>
  );
  const addedMark = (
    <span className="shrink-0 text-xs text-muted">追加済み</span>
  );
  const content = (
    <>
      {added ? (
        // 選べないので印は出さず、名前の左端だけそろえる
        <span aria-hidden="true" className="size-6 shrink-0" />
      ) : (
        <SelectMark selected={selected} />
      )}
      {onUndoReuse ? (
        // D-289：「取り消す」の分だけ幅が狭いので、長い名前と並びきらないときは「追加済み」を名前の下へ回す
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
          {label}
          {addedMark}
        </span>
      ) : (
        <>
          {label}
          {added
            ? addedMark
            : selected && (
                <span className="shrink-0 text-xs text-muted">選択中</span>
              )}
        </>
      )}
    </>
  );
  const contentClass =
    "flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 text-left";

  return (
    <li
      data-usual-item={item.id}
      className="flex items-center gap-1 border-b border-line-soft"
    >
      {added ? (
        <div className={contentClass}>{content}</div>
      ) : (
        <button
          type="button"
          aria-pressed={selected}
          onClick={onToggle}
          className={contentClass}
        >
          {content}
        </button>
      )}
      {onUndoReuse && (
        <button
          type="button"
          aria-label={`${item.name}の追加を取り消す`}
          disabled={undoing}
          onClick={onUndoReuse}
          className="btn-outline ml-2 shrink-0 btn-sm tap-target"
        >
          取り消す
        </button>
      )}
      {lastCheckedLabel && (
        <button
          type="button"
          aria-label={`${item.name}の前回のチェック：${lastCheckedLabel}。${intervalLabel ? `${intervalLabel}。` : ""}チェックの履歴`}
          aria-haspopup="dialog"
          onClick={onOpenHistory}
          className="flex min-h-11 min-w-11 shrink-0 flex-col items-end justify-center rounded-lg px-2 text-xs whitespace-nowrap text-muted hover:text-foreground"
        >
          <span suppressHydrationWarning>{lastCheckedLabel}</span>
          {intervalLabel && <span>{intervalLabel}</span>}
        </button>
      )}
    </li>
  );
}

// 選ぶ印。持ち物の完了チェック（四角）と見分けるため丸にし、選んだら塗って ✓ を出す（色だけで示さない）
function SelectMark({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-sm ${
        selected ? "border-brand bg-brand text-white" : "border-line-strong"
      }`}
    >
      {selected ? "✓" : ""}
    </span>
  );
}

// 開いたグループの下端がパネル（スクロールする一覧）の外にあれば、見えるところまで動かす。
// 行がパネルより高いときは、名前が隠れないよう行の上端に合わせる
function revealInPanel(row: HTMLElement | null) {
  const panel = row?.closest<HTMLElement>("[role=tabpanel]");
  if (!row || !panel) return;
  const panelRect = panel.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const hiddenBelow = rowRect.bottom - panelRect.bottom;
  if (hiddenBelow <= 0) return;
  panel.scrollTop += Math.min(hiddenBelow, rowRect.top - panelRect.top);
}
