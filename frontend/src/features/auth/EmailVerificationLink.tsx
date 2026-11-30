"use client";

import { AppLink } from "@/components/AppLink";
import { useEffect, useRef, useState } from "react";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { EmailVerificationResult } from "@/types/api";
import { invitePath } from "./nextPath";
import { verificationApiPath, type VerificationLink } from "./verificationLink";

type Props = {
  link: VerificationLink;
};

type Status = "verifying" | "verified" | "invalid" | "failed";

/**
 * SC-04-6 確認メールのリンクから開いた画面の、認証の結果。画面を開いた後に API-23 を呼ぶ（D-72）。
 * メールの安全確認のために先にリンクを開くサービスは JavaScript を動かさないので、認証は起きない。
 * D-137：ログインは求めず、認証した後も自分のリストへは移らない。登録した元の画面が認証を見つけて次へ進むので、
 * ここでは「元の画面に戻る」ことを案内する。元の画面を閉じた人のために、小さくログインへの入口を置く。
 */
export function EmailVerificationLink({ link }: Props) {
  const [status, setStatus] = useState<Status>("verifying");
  // 元の画面を閉じた人が進む先。招待リンクから登録した人は招待の画面（D-121）
  const [startPath, setStartPath] = useState("/lists?verified=1");
  // 開発中の Strict Mode では effect が2回動くので、1回だけ送る
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    clientApi<EmailVerificationResult>(verificationApiPath(link))
      .then((result) => {
        const invite = invitePath(result.invite_token);
        if (invite) setStartPath(`${invite}?verified=1`);
        setStatus("verified");
      })
      .catch((error: unknown) => {
        setStatus(
          error instanceof ApiError && error.code === "link_invalid"
            ? "invalid"
            : "failed",
        );
      });
  }, [link]);

  if (status === "verifying") {
    return <p role="status">メール認証を確認しています…</p>;
  }

  if (status === "verified") {
    return (
      <>
        <div role="status" className="flex flex-col gap-2">
          <p className="font-medium">メール認証が完了しました。</p>
          <p>
            登録した元の画面に戻ってください。元の画面は自動で次へ進みます。
          </p>
          <p>このタブは閉じてかまいません。</p>
        </div>
        <ClosedOriginal href={startPath} label="ログインして始める" />
      </>
    );
  }

  if (status === "invalid") {
    return (
      <>
        <div role="alert" className="flex flex-col gap-2 text-danger">
          <p>リンクの有効期限が切れているか、無効です。</p>
          <p>
            登録した元の画面の「確認メールを送り直す」から、もう一度送ってください。
          </p>
        </div>
        {/* ログインすると、待ちの画面（SC-04）の「確認メールを送り直す」を使える */}
        <ClosedOriginal href="/verify-email" label="ログインして送り直す" />
      </>
    );
  }

  return (
    <p role="alert" className="text-danger">
      {NETWORK_ERROR_MESSAGE}
    </p>
  );
}

// 元の画面を閉じた人のための入口。ログイン済みのブラウザならそのまま、未ログインなら SC-02 を通って進む
function ClosedOriginal({ href, label }: { href: string; label: string }) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-muted">元の画面を閉じた場合は</p>
      <AppLink
        href={href}
        prefetch={false}
        className="self-start text-link tap-target"
      >
        {label}
      </AppLink>
    </div>
  );
}
