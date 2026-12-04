"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useReusedRender } from "@/lib/pageReuse";

/**
 * D-148：手元に残した画面を使い回して出したときは、出した直後に裏で最新の内容に読み直す（router.refresh）。
 * Next.js の router.refresh は手元に残したほかの画面も捨てるので、よく行き来する自分のリスト一覧（SC-05）・
 * リストの内容（SC-07）・まとめ表示（SC-20）と、SC-07 から行き来するグループ整理（SC-09）では使わず、
 * それぞれが API で中身を読み直して取り込む。
 */
export function RefreshWhenReused({ renderId }: { renderId: string }) {
  const router = useRouter();
  const reused = useReusedRender(renderId);

  useEffect(() => {
    if (reused) router.refresh();
  }, [reused, router]);

  return null;
}
