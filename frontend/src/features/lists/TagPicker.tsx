"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/Icon";
import { LimitedInput } from "@/components/LimitedInput";
import { LoadingRows } from "@/components/LoadingRows";
import {
  focusNextAfterRemoval,
  useInputModality,
} from "@/components/menuFocus";
import { useMoreBelow } from "@/components/useMoreBelow";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { TagSearchResult, TagSuggestions } from "@/types/api";
import {
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  sameTag,
  tagError,
  tagLabel,
  typedTag,
} from "./tags";
import { loadTagSuggestions, rememberedTagSuggestions } from "./tagSuggestions";

// D-82：おすすめのカテゴリー関連（何のためのリストか）と共通タグ（だれと・何日・どうやって・いつ）の切り替え。
// 開いたときはいつもカテゴリー関連。見出しは役割が分かる言葉にした（利用者の指示）
const TABS = [
  { key: "category", label: "どんな場面？" },
  { key: "common", label: "どんな条件？" },
] as const;
type Tab = (typeof TABS)[number]["key"];

// 入力のたびに送らないよう、打ち終わるのを少し待ってから候補を読む
const SEARCH_DELAY_MS = 250;

type Loaded<T> = { key: string; value: T } | { key: string; error: string };

type Props = {
  // おすすめを数えるカテゴリー（公開する・したリストのカテゴリー）
  categoryId: number;
  // 開いたときに選んでいるタグ
  initial: string[];
  // SC-21 で保存している間。「完了」と閉じるボタンを押せないようにする
  saving?: boolean;
  // SC-21 で保存に失敗したときの文。選んだ内容を残したまま出す
  error?: string | null;
  // 「完了」。選んだタグを選んだ順に渡す
  onDone: (tags: string[]) => void;
  // 閉じるボタン（Esc・外枠も同じ）。開いた後の変更を捨てる
  onClose: () => void;
};

/**
 * D-82「タグを選択」。一般公開の確認（SC-07-4）と自分の公開リストの「タグを編集」（SC-21）で使う。
 * スマホ幅は画面の下から、広い画面は中央に出す（よく使う項目から追加 SC-08 と同じ形）。
 * 入力欄が空のときはおすすめ（API-94）を、文字を入れると候補（API-95）を出す。選んでいるタグと「完了」は下に固定し、一覧だけを動かす。
 * 開くたびに作り直すので、親は開いている間だけ表示する。
 */
export function TagPicker({
  categoryId,
  initial,
  saving = false,
  error,
  onDone,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const redirectIfAuthError = useAuthErrorRedirect();
  useInputModality();
  const tabsId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    category: null,
    common: null,
  });
  const [selected, setSelected] = useState<string[]>(initial);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("category");
  const [reloadCount, setReloadCount] = useState(0);
  const [loadedSuggestions, setLoadedSuggestions] =
    useState<Loaded<TagSuggestions> | null>(null);
  const [searched, setSearched] = useState<Loaded<TagSearchResult> | null>(
    null,
  );
  // Enter・「＋『…』を追加」を押してから、候補（同じタグがあるか）を読み終えるまで
  const [adding, setAdding] = useState(false);
  // 動く一覧（おすすめ・入力したときの候補）の下に続きがあるか
  const [listRef, moreBelow] = useMoreBelow();

  const full = selected.length >= TAG_MAX_COUNT;
  const keyword = typedTag(query);
  const keywordError = keyword === "" ? undefined : tagError(keyword);
  const suggestionKey = `${categoryId}-${reloadCount}`;
  // 読めたおすすめはカテゴリーごとに覚えておき、次に開いたときにすぐ出す（裏で読み直して入れ替える）
  const remembered = rememberedTagSuggestions(categoryId);
  const suggestions =
    loadedSuggestions?.key === suggestionKey
      ? loadedSuggestions
      : remembered
        ? { key: suggestionKey, value: remembered }
        : null;
  const candidates = searched?.key === keyword ? searched : null;
  // D-267：カテゴリー関連のおすすめが0件（初期タグのない「その他」で、人気タグもまだないとき）は、
  // 切り替えを出さずに共通タグだけを出す。読み込み中は出すかが分からないので、読み終えてから出す
  // （出しておいて0件で消すと、開いた直後に一覧が上下に動く。ふつうは開く前に先読みして読み終えている）
  const showTabs =
    suggestions !== null &&
    !("error" in suggestions) &&
    suggestions.value.category.length > 0;
  const shownTab: Tab = showTabs ? tab : "common";

  useEffect(() => {
    openModal(ref.current);
  }, []);

  // 閉じるボタン・Esc・外枠は、開いた後の変更を捨てる。保存中は閉じない
  function closeIfIdle() {
    if (!saving) onClose();
  }
  const backdrop = useBackdropDismiss(closeIfIdle);

  // おすすめ（API-94）。開いたときと「もう一度読み込む」で読む
  useEffect(() => {
    let ignore = false;
    loadTagSuggestions(categoryId)
      .then((value) => {
        if (ignore) return;
        setLoadedSuggestions({ key: suggestionKey, value });
      })
      .catch((failure: unknown) => {
        if (ignore || redirectIfAuthError(failure)) return;
        if (rememberedTagSuggestions(categoryId)) return;
        setLoadedSuggestions({
          key: suggestionKey,
          error: NETWORK_ERROR_MESSAGE,
        });
      });
    return () => {
      ignore = true;
    };
  }, [categoryId, suggestionKey, redirectIfAuthError]);

  // 入力したときの候補（API-95）。使えない文字があるときは探さず、理由だけを出す
  useEffect(() => {
    if (keyword === "" || keywordError) return;
    let ignore = false;
    const timer = setTimeout(() => {
      clientApi<TagSearchResult>(`/tags?${new URLSearchParams({ keyword })}`)
        .then((value) => {
          if (!ignore) setSearched({ key: keyword, value });
        })
        .catch((failure: unknown) => {
          if (ignore || redirectIfAuthError(failure)) return;
          setSearched({ key: keyword, error: NETWORK_ERROR_MESSAGE });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [keyword, keywordError, redirectIfAuthError]);

  function isSelected(name: string) {
    return selected.some((tag) => sameTag(tag, name));
  }

  // 押すと選び、もう一度押すと外す。5個のときは足せないが外せる
  function toggle(name: string) {
    if (isSelected(name)) {
      setSelected((tags) => tags.filter((tag) => !sameTag(tag, name)));
    } else if (!full) {
      setSelected((tags) => [...tags, name]);
    }
  }

  // 利用者が案から選んだ：検索の候補から選んだら、入力欄を空にしておすすめに戻す（「＋『…』を追加」と同じ）。
  // 外したときは候補を残す。押した行が消えるので、キーボードで選んだときだけカーソルを入力欄へ戻す（D-189）
  function toggleFound(name: string) {
    const picking = !isSelected(name) && !full;
    toggle(name);
    if (!picking) return;
    setQuery("");
    focusNextAfterRemoval(inputRef.current);
  }

  // 同じタグが候補にない・まだ選んでいないときだけ、入れた文字を新しいタグとして足せる（DB へは確定したときに登録する）
  const canAdd =
    candidates !== null &&
    "value" in candidates &&
    !candidates.value.exact_match &&
    !keywordError &&
    !isSelected(keyword);
  // 候補にない新しいタグを選んだ後に同じ文字を入れたときは、選んでいる行として先頭に出す（外せるように）
  const rows =
    candidates && "value" in candidates
      ? [
          ...selected.filter(
            (tag) =>
              sameTag(tag, keyword) &&
              !candidates.value.tags.some((name) => sameTag(name, tag)),
          ),
          ...candidates.value.tags,
        ]
      : [];

  // 入力した文字を足す（Enter・「＋『…』を追加」）。同じタグがあればそのタグを選ぶ（表示は先に登録された書き方）。
  // 候補をまだ読んでいなければ読んでから決める。足したら入力を空にして、次のタグを続けて入れられるようにする
  async function addTyped() {
    const name = keyword;
    if (name === "" || keywordError || adding || saving) return;
    // 5個のときは足せない。「タグは5個までです。」を出したまま、入れた文字を残す
    // （空にすると足せたように見える。1つ外せば、そのまま Enter で足せる）
    if (full && !isSelected(name)) return;
    let result =
      candidates && "value" in candidates ? candidates.value : undefined;
    if (result === undefined) {
      setAdding(true);
      try {
        result = await clientApi<TagSearchResult>(
          `/tags?${new URLSearchParams({ keyword: name })}`,
        );
        setSearched({ key: name, value: result });
      } catch (failure: unknown) {
        if (!redirectIfAuthError(failure))
          setSearched({ key: name, error: NETWORK_ERROR_MESSAGE });
        return;
      } finally {
        setAdding(false);
      }
    }
    const tag = result.exact_match ? result.tags[0] : name;
    setSelected((tags) =>
      tags.some((entry) => sameTag(entry, tag)) || tags.length >= TAG_MAX_COUNT
        ? tags
        : [...tags, tag],
    );
    // 読んでいる間に打ち直していたら、その文字は残す
    setQuery((current) => (typedTag(current) === name ? "" : current));
  }

  // Enter：「＋『…』を追加」と同じ（候補を読む前でも足せる）。
  // 日本語の変換を確定する Enter では足さない（Safari は確定の Enter を isComposing なしの keyCode 229 で知らせる。項目の追加欄と同じ、D-73）
  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    event.preventDefault();
    // 空の Enter（スマホのキーボードの「完了」）はキーボードを閉じる（公開リストの検索と同じ、利用者が案から選んだ）
    if (keyword === "") {
      event.currentTarget.blur();
      return;
    }
    void addTyped();
  }

  // 左右の矢印キーでも切り替え、切り替えた先へカーソルを移す（SC-08 と同じ）
  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = tab === "category" ? "common" : "category";
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${tabsId}-heading`}
      onCancel={(event) => {
        event.preventDefault();
        closeIfIdle();
      }}
      {...backdrop}
      // スマホ幅（640px未満）は親指で選びやすいよう画面の下から出し、640px以上は中央に出す（SC-08 と同じ）
      className="mx-auto mt-auto mb-0 max-h-[calc(100dvh-2rem)] w-full max-w-[640px] rounded-t-3xl bg-background p-0 text-foreground backdrop:bg-overlay/50 sm:my-auto sm:max-w-lg sm:rounded-2xl short:overflow-y-auto short:overscroll-contain"
    >
      {/* 候補の件数や読み込み・切り替えで、下の「完了」が上下に動かないよう高さを決めておく。
          利用者の指示：スマホ幅は候補を多く見せるよう、上を少し空けて画面の高さいっぱいに広げる。
          低い画面（short:、スマホの横向きなど）は一覧の場所がなくなるので、高さを決めずにダイアログ全体を動かす。
          下の欄を貼り付けると、開いたときに一覧が隠れて見えないので貼り付けない */}
      <div className="flex h-[calc(100dvh-2rem)] flex-col gap-4 px-5 py-5 sm:h-[min(85dvh,40rem)] short:h-auto">
        <div className="flex shrink-0 items-center gap-3">
          <h2 id={`${tabsId}-heading`} className="text-lg font-bold">
            タグを選択
          </h2>
          <span className="ml-auto text-sm text-muted">
            {selected.length}/{TAG_MAX_COUNT}
          </span>
          <button
            type="button"
            aria-label="閉じる"
            onClick={closeIfIdle}
            disabled={saving}
            className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted press hover:bg-sunken disabled:opacity-50"
          >
            <Icon name="close" className="size-6" />
          </button>
        </div>

        <div className="shrink-0">
          <label htmlFor={inputId} className="sr-only">
            タグを検索・追加
          </label>
          <LimitedInput
            ref={inputRef}
            maxChars={TAG_MAX_LENGTH}
            id={inputId}
            type="text"
            enterKeyHint="done"
            autoComplete="off"
            placeholder="タグを検索・追加"
            value={query}
            disabled={saving}
            aria-describedby={`${inputId}-error`}
            aria-invalid={Boolean(keywordError)}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            className="field w-full"
          />
          {keywordError ? (
            <p
              id={`${inputId}-error`}
              role="alert"
              className="mt-1 text-sm text-danger"
            >
              {keywordError}
            </p>
          ) : (
            // 利用者が案から選んだ：5個のときに新しいタグを入れたら、足せない理由を出す（Laravel の文と同じ）
            full &&
            keyword !== "" &&
            !isSelected(keyword) && (
              <p id={`${inputId}-error`} className="mt-1 text-sm text-muted">
                タグは{TAG_MAX_COUNT}個までです。
              </p>
            )
          )}
        </div>

        {keyword === "" ? (
          <>
            {/* おすすめの切り替え。見た目は SC-08 の「項目」「グループ」と同じ。選んでいる方は色だけでなく太字でも示す */}
            {showTabs && (
              <div
                role="tablist"
                aria-label="おすすめの種類"
                className="flex shrink-0 gap-1 rounded-xl border border-line bg-sunken p-1"
              >
                {TABS.map(({ key, label }) => {
                  const current = key === tab;
                  return (
                    <button
                      key={key}
                      ref={(element) => {
                        tabRefs.current[key] = element;
                      }}
                      type="button"
                      role="tab"
                      id={`${tabsId}-${key}`}
                      aria-selected={current}
                      aria-controls={`${tabsId}-panel`}
                      tabIndex={current ? 0 : -1}
                      onClick={() => setTab(key)}
                      onKeyDown={handleTabKeyDown}
                      className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        current
                          ? "bg-brand font-bold text-white"
                          : "text-muted press-soft hover:bg-brand-soft hover:text-brand-deep"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
            <div
              // 切り替えたら一覧を作り直し、前の一覧で動かした位置を残さず先頭から見せる
              key={shownTab}
              ref={listRef}
              id={`${tabsId}-panel`}
              role={showTabs ? "tabpanel" : "group"}
              aria-label={showTabs ? undefined : "おすすめ"}
              aria-labelledby={showTabs ? `${tabsId}-${shownTab}` : undefined}
              aria-busy={suggestions === null}
              className={`min-h-0 flex-1 overflow-y-auto overscroll-contain short:flex-none short:overflow-visible ${moreBelow ? "fade-bottom" : ""}`}
            >
              {suggestions === null ? (
                <LoadingRows rows={6} />
              ) : "error" in suggestions ? (
                <div className="flex flex-col gap-2">
                  <p role="alert" className="text-danger">
                    {suggestions.error}
                  </p>
                  <button
                    type="button"
                    onClick={() => setReloadCount((count) => count + 1)}
                    className="self-start btn-outline btn-sm"
                  >
                    もう一度読み込む
                  </button>
                </div>
              ) : (
                <TagRows
                  names={suggestions.value[shownTab]}
                  isSelected={isSelected}
                  full={full}
                  disabled={saving}
                  onToggle={toggle}
                />
              )}
            </div>
          </>
        ) : (
          // 文字を入れている間は、おすすめと切り替えを隠して候補を出す。文字を消すとおすすめに戻る
          <div
            ref={listRef}
            aria-busy={!keywordError && candidates === null}
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain short:flex-none short:overflow-visible ${moreBelow ? "fade-bottom" : ""}`}
          >
            {keywordError ? null : candidates === null ? (
              <LoadingRows rows={3} />
            ) : "error" in candidates ? (
              <p role="alert" className="text-danger">
                {candidates.error}
              </p>
            ) : (
              <>
                {/* 利用者が案から選んだ：入力欄の横の「追加」はやめ、候補の一番上に出して、文字を入れたらすぐ見えるようにする */}
                {canAdd && (
                  <button
                    type="button"
                    // 押しても入力欄からカーソルを外さない（スマホのキーボードを閉じずに続けて入れられるように）
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void addTyped()}
                    disabled={full || adding || saving}
                    className="flex min-h-11 w-full items-center gap-2 border-b border-line-soft px-2 py-1.5 text-left font-medium text-brand press disabled:opacity-40"
                  >
                    <Icon name="plus" className="size-5" />
                    <span className="min-w-0 wrap-break-word">
                      『{keyword}』を追加
                    </span>
                  </button>
                )}
                <TagRows
                  names={rows}
                  isSelected={isSelected}
                  full={full}
                  disabled={saving}
                  onToggle={toggleFound}
                />
                {rows.length === 0 && !canAdd && (
                  <p className="text-muted">見つかりませんでした。</p>
                )}
              </>
            )}
          </div>
        )}

        {/* 選んでいるタグ（押すと外す）と「完了」。一覧を動かしても下に残す（低い画面では一覧の後ろに置き、ダイアログを動かして押す） */}
        <div className="flex shrink-0 flex-col gap-3 border-t border-line pt-3">
          {selected.length === 0 ? (
            <p className="flex min-h-8 items-center text-sm text-muted">
              {TAG_MAX_COUNT}個まで選べます
            </p>
          ) : (
            // 利用者の指示：スマホ幅で横に流すと5個目まで見えないので、折り返してすべてを見せる
            <ul
              aria-label="選んでいるタグ"
              className="flex min-h-8 flex-wrap gap-2"
            >
              {selected.map((name) => (
                <li key={name} className="max-w-full min-w-0">
                  <button
                    type="button"
                    aria-label={`「${tagLabel(name)}」を外す`}
                    onClick={() => toggle(name)}
                    disabled={saving}
                    className="tag-token tap-target press-soft"
                  >
                    {tagLabel(name)}
                    <Icon name="close" className="size-4 text-brand" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => onDone(selected)}
            disabled={saving}
            className="btn-primary w-full"
          >
            {saving ? "保存中…" : "完了"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function TagRows({
  names,
  isSelected,
  full,
  disabled,
  onToggle,
}: {
  names: string[];
  isSelected: (name: string) => boolean;
  full: boolean;
  disabled: boolean;
  onToggle: (name: string) => void;
}) {
  return (
    <ul className="flex flex-col">
      {names.map((name) => {
        const on = isSelected(name);
        return (
          <li key={name} className="border-b border-line-soft">
            {/* 選んだタグは薄い緑の地にし、チェックの印と太字でも示す（色だけで示さない。利用者の指示で地の色を足した）。
                5個のときは、選んでいないタグを薄くして押せなくする */}
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(name)}
              disabled={disabled || (!on && full)}
              className={`flex min-h-11 w-full items-center justify-between gap-3 px-2 py-1.5 text-left disabled:opacity-40 ${
                on
                  ? "bg-brand-soft font-medium text-brand-deep press-soft"
                  : "press"
              }`}
            >
              <span className="min-w-0 wrap-break-word">{tagLabel(name)}</span>
              {on && <Icon name="check" className="size-5 text-brand" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
