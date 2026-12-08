"use client";

import { AppLink } from "@/components/AppLink";
import { useState, type FormEvent } from "react";
import { FieldError } from "@/components/FieldError";
import { DisplayNameField } from "@/features/lists/DisplayNameField";
import { validateDisplayName } from "@/features/lists/validation";
import { clientApi } from "@/lib/api/client";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import { withFrom } from "@/lib/backPath";
import { reloadTo } from "@/lib/reloadTo";
import { PasswordInput } from "./PasswordInput";
import { useFieldErrors } from "./useFieldErrors";
import { firstErrors, validateEmail, validatePassword } from "./validation";

// 画面の上からの並び。C-04 で最初のエラーへカーソルを移すのに使う（欄のIDと同じ名前）
const FIELDS = ["email", "password", "display_name"] as const;

type Props = {
  // SC-02・SC-14の「←」でこの画面へ戻すためのパス（共通2）
  currentPath: string;
  // ログイン（SC-02）へのリンク。ログインから来たときは、ログイン後の行き先を保ったまま戻す
  loginHref: string;
  // D-121：共同編集の招待リンクから来たときの、招待リンクの文字。登録と一緒に送る
  inviteToken: string | null;
};

// SC-03 新規会員登録
export function RegisterForm({ currentPath, loginHref, inviteToken }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const fieldErrors = useFieldErrors(FIELDS);
  const [formError, setFormError] = useState<Error | null>(null);
  // D-127：共同編集のメンバーに見せる表示名。入力欄の部品（DisplayNameField）が値を持たないので、ここで持つ
  const [displayName, setDisplayName] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setFormError(null);

    // C-01・C-04：送信前に画面でも全項目を確かめる。最終的な判定は Laravel が行う
    const errors = {
      email: validateEmail(email),
      password: validatePassword(password),
      display_name: validateDisplayName(displayName),
    };
    if (fieldErrors.hasAny(errors)) {
      fieldErrors.show(errors);
      return;
    }

    setSubmitting(true);
    fieldErrors.reset();

    try {
      // 空白の削除と小文字化は Laravel が行うので、入力のまま送る
      const body = { email, password, display_name: displayName };
      await clientApi("/register", {
        method: "POST",
        // D-121：招待リンクから来た人だけ、招待リンクの文字を添える（Laravel が覚え、メール認証の後に返す）
        body: inviteToken ? { ...body, invite_token: inviteToken } : body,
      });
      // 移動が終わるまで送信中のままにして、二重送信を防ぐ。
      // D-121・D-137：招待リンクから来た人は、待ちの画面（SC-04）が認証を見つけた後に招待の画面へ進めるよう、招待を引き継ぐ
      // D-148：読み込み直して移り、前にログインしていた人の画面を手元に残さない
      reloadTo(
        inviteToken ? `/verify-email?invite=${inviteToken}` : "/verify-email",
      );
    } catch (error) {
      const serverErrors =
        error instanceof ApiError && error.code === "validation_error"
          ? firstErrors(error.errors, FIELDS)
          : {};

      if (fieldErrors.hasAny(serverErrors)) {
        fieldErrors.show(serverErrors);
      } else {
        // C-04：項目に結びつかないエラーはフォームの上に出す
        setFormError(error instanceof Error ? error : new Error());
      }
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      {formError && (
        <RegisterError
          error={formError}
          currentPath={currentPath}
          loginHref={loginHref}
        />
      )}

      <div>
        <label htmlFor="email" className="mb-1 block font-bold">
          メールアドレス
        </label>
        {/* SC-03-2：入力した文字を見直しやすい大きさで表示する */}
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          aria-describedby="email-error"
          aria-invalid={Boolean(fieldErrors.errors.email)}
          onChange={() => fieldErrors.clear("email")}
          className="field w-full text-lg"
        />
        <FieldError id="email-error" message={fieldErrors.errors.email} />
      </div>

      <div>
        <label htmlFor="password" className="mb-1 block font-bold">
          パスワード
        </label>
        <p id="password-hint" className="mb-1 text-sm text-muted">
          空白を含めず、半角の英字・数字・記号で8〜72文字
        </p>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          describedBy="password-hint password-error"
          invalid={Boolean(fieldErrors.errors.password)}
          onChange={() => fieldErrors.clear("password")}
        />
        <FieldError id="password-error" message={fieldErrors.errors.password} />
      </div>

      {/* SC-03・D-127：共同編集の招待・参加で入れ直さなくて済むよう、登録のときに入れてもらう。
          初めて見る人にも何を入れるか分かるよう、ここだけ「表示名（ニックネーム）」と呼ぶ */}
      <DisplayNameField
        id="display_name"
        label="表示名（ニックネーム）"
        hint="本名でなくてもかまいません。共同編集のメンバーに表示されます。一般公開では、公開するか選べます。"
        value={displayName}
        onChange={(value) => {
          setDisplayName(value);
          fieldErrors.clear("display_name");
        }}
        error={fieldErrors.errors.display_name}
        disabled={false}
      />

      <button type="submit" disabled={submitting} className="btn-primary">
        登録する
      </button>
    </form>
  );
}

// 02_画面配置 SC-03-4：画面は code で文言を決める
function RegisterError({
  error,
  currentPath,
  loginHref,
}: {
  error: Error;
  currentPath: string;
  loginHref: string;
}) {
  const code = error instanceof ApiError ? error.code : null;

  if (code === "email_already_registered") {
    return (
      <div role="alert" className="text-danger">
        <p>
          このメールアドレスはすでに登録されています。ログインするか、パスワードを再設定してください。
        </p>
        <div className="mt-2 flex flex-wrap gap-3">
          <AppLink href={loginHref} className="btn-outline btn-sm tap-target">
            ログイン
          </AppLink>
          <AppLink
            href={withFrom("/forgot-password", currentPath)}
            className="btn-outline btn-sm tap-target"
          >
            パスワードを再設定
          </AppLink>
        </div>
      </div>
    );
  }

  return (
    <p role="alert" className="text-danger">
      {code === "too_many_requests"
        ? "しばらくしてから再度お試しください。"
        : code === "validation_error"
          ? // V-28：招待リンクの文字には入力欄がないので、その理由をここに出す（D-121）
            ((error instanceof ApiError
              ? error.errors.invite_token?.[0]
              : undefined) ?? error.message)
          : NETWORK_ERROR_MESSAGE}
    </p>
  );
}
