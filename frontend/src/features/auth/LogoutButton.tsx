"use client";

import { useState } from "react";
import { clientApi } from "@/lib/api/client";
import { NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { reloadTo } from "@/lib/reloadTo";

// SC-12-6 ログアウト
export function LogoutButton() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setSubmitting(true);
    setError(null);

    try {
      await clientApi("/logout", { method: "POST" });
      // D-148：読み込み直して移り、ログアウトした人の画面を手元に残さない
      reloadTo("/");
    } catch {
      // Laravel のトークンを無効にできなかったときは Cookie が残るので、もう一度押せる
      setError(NETWORK_ERROR_MESSAGE);
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={handleClick}
        disabled={submitting}
        className="btn-outline w-full"
      >
        ログアウト
      </button>
    </div>
  );
}
