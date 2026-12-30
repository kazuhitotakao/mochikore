"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// 通信できるときにアプリの中で移ってきた画面で、知らせを出すまでの時間。ふつうはその前に読み直せる
const LATE_MS = 3000;

/**
 * D-304：端末に覚えた内容を、最新の内容に読み直せたか。
 * isFirstLoad は、通信できずにこの画面から開いたとき（すぐ知らせる）。通信が戻った後にアプリの中で戻ってきたときは、
 * Next.js がこの画面を使い回すので、読み直しに時間がかかったときだけ知らせる
 */
export function useFreshness(isFirstLoad: boolean) {
  const [isFresh, setFresh] = useState(false);
  const [isLate, setLate] = useState(isFirstLoad);

  useEffect(() => {
    if (isLate) return;
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, [isLate]);

  return { isFresh, setFresh, isNoticeShown: !isFresh && isLate };
}

/** D-304：端末に覚えた内容で出している間の知らせ。最新の内容を読めたら消す */
export function OfflineNotice({
  isShown,
  className = "",
}: {
  isShown: boolean;
  className?: string;
}) {
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const spaceRef = useRef(0);

  // 下を見ている間に消えても、押そうとした行が動かないようにする。
  // Chrome などは自分で位置を保つ（scroll anchoring）。Safari にはないので、消えた分だけ動かす
  useLayoutEffect(() => {
    const notice = noticeRef.current;
    if (!notice) return;
    if (isShown) {
      const next = notice.nextElementSibling;
      spaceRef.current = next
        ? next.getBoundingClientRect().top - notice.getBoundingClientRect().top
        : 0;
    } else if (!CSS.supports("overflow-anchor", "auto")) {
      window.scrollBy(0, -spaceRef.current);
    }
  }, [isShown]);

  return (
    <p
      ref={noticeRef}
      hidden={!isShown}
      role="status"
      className={`rounded-lg bg-sunken px-4 py-3 text-sm text-muted ${className}`}
    >
      {/* 狭い画面では「、」で折り返す */}
      <span className="inline-block">通信できないため、</span>
      <span className="inline-block">
        前に開いたときの内容を表示しています。
      </span>
    </p>
  );
}
