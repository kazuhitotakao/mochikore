<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\User;
use Illuminate\Auth\Events\Registered;
use Illuminate\Auth\Events\Verified;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;

/**
 * 登録時のメール認証（D-19・API-01・23・24）。
 */
class EmailVerification
{
    // API-24・D-19：同じアドレスへの確認メールは60秒あける。登録時の送信からも数える
    public const RESEND_INTERVAL_SECONDS = 60;

    public function sendAfterRegistration(User $user): void
    {
        // API-01：Registered イベントで、Laravel標準のリスナーが確認メールを送る
        event(new Registered($user));
        $this->startInterval($user);
    }

    public function resend(User $user): void
    {
        // API-24：認証済みなら送らずに終える（204）
        if ($user->hasVerifiedEmail()) {
            return;
        }

        $key = $this->intervalKey($user);
        if (RateLimiter::tooManyAttempts($key, 1)) {
            throw new ApiException(
                ApiErrorCode::TooManyRequests,
                'しばらくしてから再度お試しください。',
                RateLimiter::availableIn($key),
            );
        }

        $user->sendEmailVerificationNotification();
        $this->startInterval($user);
    }

    /**
     * API-23：署名と期限は signed:relative ミドルウェアで確かめた後に呼ぶ。
     * 本人はログインではなくリンクの id・hash で決める（D-137。ほかの人がログインしているブラウザで開いても、リンクの本人を認証する）。
     * 登録のときに覚えた招待リンクの文字（D-121）があれば返す。認証済みの人がもう一度開いたときは null。
     */
    public function verify(string $id, string $hash): ?string
    {
        // 数字でない id は MySQL が数値に読み替えて別の人に当たりうるので、探す前に断る
        if (! ctype_digit($id)) {
            throw $this->linkInvalid();
        }

        return DB::transaction(function () use ($id, $hash) {
            // D-44：定期削除との前後を確定させ、削除済みの本人を認証成功として返さない。
            $account = User::whereKey($id)->lockForUpdate()->first() ?? throw $this->linkInvalid();

            // 登録した後にアドレスが変わったリンクも、不正なリンクと同じ応答にする
            if (! hash_equals((string) $account->getKey(), $id)
                || ! hash_equals(sha1($account->getEmailForVerification()), $hash)) {
                throw $this->linkInvalid();
            }

            if ($account->hasVerifiedEmail()) {
                return null;
            }

            // D-121：招待リンクから登録した人の招待は、認証が済んだこのときに1回だけ返し、覚えていた値を消す
            $inviteToken = $account->pending_invite_token;
            $account->pending_invite_token = null;
            $account->markEmailAsVerified();
            event(new Verified($account));

            return $inviteToken;
        }, 3);
    }

    /**
     * 確認メールのリンク。Next.jsのSC-04を開かせ、画面がAPI-23を呼ぶ（D-72）。
     * Next.jsはLaravelへ別のホストで送るので、署名にはホストを含めない（absolute: false）。
     * トークンはURLに入れない。
     */
    public function verificationUrl(User $user): string
    {
        $apiUrl = URL::temporarySignedRoute(
            'verification.verify',
            now()->addMinutes(config('auth.verification.expire', 60)),
            ['id' => $user->getKey(), 'hash' => sha1($user->getEmailForVerification())],
            absolute: false,
        );
        parse_str((string) parse_url($apiUrl, PHP_URL_QUERY), $signed);

        return rtrim(config('app.frontend_url'), '/').'/verify-email?'.http_build_query([
            'id' => $user->getKey(),
            'hash' => sha1($user->getEmailForVerification()),
            'expires' => $signed['expires'],
            'signature' => $signed['signature'],
        ]);
    }

    private function linkInvalid(): ApiException
    {
        return new ApiException(ApiErrorCode::LinkInvalid, 'リンクの有効期限が切れているか、無効です。');
    }

    private function startInterval(User $user): void
    {
        RateLimiter::hit($this->intervalKey($user), self::RESEND_INTERVAL_SECONDS);
    }

    private function intervalKey(User $user): string
    {
        return 'verification-email:'.$user->getEmailForVerification();
    }
}
