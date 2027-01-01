<?php

namespace App\Services;

use App\Enums\AiRequestStatus;
use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Exceptions\PhotoReadingFailedException;
use App\Models\AiRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use SensitiveParameter;
use Throwable;

/**
 * 写真に書いてある項目を読み取る（API-99、F-53）。リストは変えない。登録は PhotoReadingRegistrationService。
 * 写真・読み取った文字・答えは、表にもログにも残さない（D-310）。引数に SensitiveParameter を付け、例外の記録にも出さない。
 */
class PhotoReadingService
{
    public function __construct(
        private PhotoReadingAccess $access,
        private PhotoReader $reader,
        private PhotoReadingNormalizer $normalizer,
    ) {}

    /**
     * @return array<string, mixed> reading_id と、PhotoReadingNormalizer が整えた候補
     */
    public function read(User $user, #[SensitiveParameter] string $jpeg): array
    {
        $this->access->ensureAvailable();
        $this->access->ensureWithinLimits();
        $reading = $this->start($user);

        // 読み取りは長くかかるので、本人の行をロックしたまま待たない（ほかの操作を止めないため）
        try {
            $candidates = $this->normalizer->normalize($this->reader->read($jpeg));
        } catch (Throwable $e) {
            $reading->update(['status' => AiRequestStatus::Failed]);

            throw $e instanceof PhotoReadingFailedException
                ? new ApiException(ApiErrorCode::AiReadFailed, '読み取れませんでした。もう一度お試しください。')
                : $e;
        }
        // 項目がなかった・文字を読めなかった回も、答えは届いている
        $reading->update(['status' => AiRequestStatus::Succeeded]);

        return ['reading_id' => $reading->id, ...$candidates];
    }

    /**
     * D-309：1人1件ずつ。前の読み取りが終わっていなければ断り、終わっていれば今回の行を「読み取り中」で足す。
     */
    private function start(User $user): AiRequest
    {
        return DB::transaction(function () use ($user): AiRequest {
            // C-05：連打などで同時に届いても、後のほうが先の「読み取り中」を見られるよう、本人の行をロックしてから確かめる
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();

            $running = $user->aiRequests()
                ->where('status', AiRequestStatus::Processing)
                ->where('created_at', '>', now()->subSeconds(AiRequest::PROCESSING_SECONDS))
                ->latest('id')
                ->first();
            if ($running !== null) {
                $until = $running->created_at->addSeconds(AiRequest::PROCESSING_SECONDS);

                throw new ApiException(
                    ApiErrorCode::TooManyRequests,
                    '前の読み取りが終わっていません。少し待ってからお試しください。',
                    max(1, (int) ceil(now()->diffInSeconds($until))),
                );
            }

            return $user->aiRequests()->create([
                'feature' => AiRequest::FEATURE_LIST_PHOTO,
                'status' => AiRequestStatus::Processing,
                // D-309：仮の読み取りは、回数にも費用にも数えない（is_counted と estimated_cost_yen は、表の既定値の false・0 のまま）
                'provider' => PhotoReadingAccess::FAKE_READER,
                'cost_yen' => 0,
            ]);
        });
    }
}
