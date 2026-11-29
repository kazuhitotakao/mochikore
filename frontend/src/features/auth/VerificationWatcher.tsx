"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { clientApi } from "@/lib/api/client";
import type { User } from "@/types/api";
import { useAuthErrorRedirect } from "./useAuthErrorRedirect";

// D-137：画面が前に出ている間に、メール認証が済んだかを確かめる間隔
const CHECK_INTERVAL_MS = 5000;

/**
 * SC-04 の待ちの画面（会員登録・ログインの後）。確認メールのリンクを別のタブ・端末で開いて認証が済んだら、
 * この画面のまま次へ進む（D-137）。本人の情報（API-04）を、画面が前に出ている間は5秒ごと、
 * タブの切り替え・アプリに戻ったときはすぐに読み直す。裏にある間は読まない。
 * 自動の通信なので、ログインの期限は延ばさない（D-36）。
 * この画面は登録・ログインのときに受け取ったログインのまま使うので、新しいトークンは受け取らない。
 */
export function VerificationWatcher() {
  const router = useRouter();
  const redirectOnAuthError = useAuthErrorRedirect();

  useEffect(() => {
    let stopped = false;
    let checking = false;

    async function check() {
      if (stopped || checking || document.visibilityState !== "visible") {
        return;
      }
      checking = true;
      try {
        const user = await clientApi<User>("/me", { userActivity: false });
        if (!stopped && user.email_verified_at) {
          stopped = true;
          // 行き先（招待の画面・自分のリスト一覧）は Server Component が決めて移す
          router.refresh();
        }
      } catch (error) {
        // ログインが切れたときは SC-02 へ。通信の失敗は次の確認でやり直す
        if (redirectOnAuthError(error)) stopped = true;
      } finally {
        checking = false;
      }
    }

    function checkWhenShown() {
      if (document.visibilityState === "visible") void check();
    }

    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", checkWhenShown);
    window.addEventListener("focus", checkWhenShown);
    // 戻るでページごと戻ったとき（iPhone の Safari など）
    window.addEventListener("pageshow", checkWhenShown);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkWhenShown);
      window.removeEventListener("focus", checkWhenShown);
      window.removeEventListener("pageshow", checkWhenShown);
    };
  }, [router, redirectOnAuthError]);

  return (
    <p className="card-sunken px-4 py-3">
      この画面のままお待ちください。メールのリンクを開くと、自動で次へ進みます。
    </p>
  );
}
