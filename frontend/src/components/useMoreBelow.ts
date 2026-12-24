"use client";

import { useEffect, useState } from "react";

/**
 * 縦に動く一覧で、下にまだ続きがあるか。続きがあるときだけ下の端をぼかして（globals.css の fade-bottom）、
 * 一覧が途中で切れていることを示す（D-82「タグを選択」、利用者が案から選んだ）。
 * 返す ref は動く一覧の要素に付ける。中身の入れ替え・高さの変化・動かしたときに測り直す
 */
export function useMoreBelow(): [(node: HTMLElement | null) => void, boolean] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    if (!node) return;
    const measure = () =>
      setMore(node.scrollHeight - node.scrollTop - node.clientHeight > 1);
    // 見始めたときにも一度知らせが来るので、最初の測りもここで行う
    const resize = new ResizeObserver(measure);
    const watchChildren = () => {
      for (const child of node.children) resize.observe(child);
    };
    const mutation = new MutationObserver(() => {
      watchChildren();
      measure();
    });
    resize.observe(node);
    watchChildren();
    mutation.observe(node, { childList: true, subtree: true });
    node.addEventListener("scroll", measure, { passive: true });
    return () => {
      resize.disconnect();
      mutation.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, [node]);

  return [setNode, node ? more : false];
}
