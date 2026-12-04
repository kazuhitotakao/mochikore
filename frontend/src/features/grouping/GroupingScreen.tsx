"use client";

import { useRouter } from "next/navigation";
import {
  type ComponentProps,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import { useAuthErrorRedirect } from "@/features/auth/useAuthErrorRedirect";
import { clientApi } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { useReusedRender } from "@/lib/pageReuse";
import type { GroupingState } from "@/types/api";
import { GroupingEditor } from "./GroupingEditor";
import { lastGrouping, rememberGrouping } from "./groupingSnapshot";

type Props = ComponentProps<typeof GroupingEditor> & {
  // D-148：ページ（Server Component）が描くたびに作る印。使い回した画面かを見分ける
  renderId: string;
};

/**
 * SC-09 グループ整理の画面。D-148：使い回して出したときは、すぐ裏で分類だけを読み直す（API-29）。
 * 画面ごとの読み直し（router.refresh）は手元に残したリストの内容（SC-07）も捨て、「←」で戻ると
 * 骨組みが出てサーバーを待つことになるため、SC-05・SC-07・SC-20 と同じく API で読み直す。
 * 分類が変わっていたら（grouping_revision）、今までどおり新しい内容で下書きを作り直す
 */
export function GroupingScreen({
  renderId,
  initialState,
  listId,
  ...editorProps
}: Props) {
  const router = useRouter();
  const redirectIfAuthError = useAuthErrorRedirect();
  const reused = useReusedRender(renderId);
  // 使い回したときは、最後に分かっている分類から始める（保存した後に、保存の前の分類が一瞬出ないように）
  const [start] = useState(() => ({
    renderId,
    state: reused ? (lastGrouping(listId) ?? initialState) : initialState,
  }));
  // 読み直した分類と、どの画面の分か。サーバーが新しく描いた画面には、その画面の内容を使う
  const [latest, setLatest] = useState<{
    renderId: string;
    state: GroupingState;
  } | null>(null);
  const state =
    latest?.renderId === renderId
      ? latest.state
      : start.renderId === renderId
        ? start.state
        : initialState;

  // サーバーが描いたばかりの分類は、次に使い回したときのために覚える
  useEffect(() => {
    if (!reused) rememberGrouping(listId, initialState);
  }, [reused, listId, initialState]);

  const handleRevalidateFailure = useEffectEvent((failure: unknown) => {
    if (redirectIfAuthError(failure)) return;
    // D-43：消されたリストは、画面ごと読み直して「ページが見つかりません」を出す
    if (failure instanceof ApiError && failure.status === 404) {
      router.refresh();
    }
    // 通信の失敗では、出している内容のままにする（自動では送り直さない）
  });

  useEffect(() => {
    if (!reused) return;
    let cancelled = false;
    clientApi<GroupingState>(`/lists/${listId}/grouping`).then(
      (fresh) => {
        if (cancelled) return;
        rememberGrouping(listId, fresh);
        setLatest({ renderId, state: fresh });
      },
      (failure: unknown) => {
        if (!cancelled) handleRevalidateFailure(failure);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reused, listId, renderId]);

  return (
    <GroupingEditor
      // D-148：読み直して分類が変わっていたら、新しい内容で下書きを作り直す
      key={state.grouping_revision}
      listId={listId}
      initialState={state}
      {...editorProps}
    />
  );
}
