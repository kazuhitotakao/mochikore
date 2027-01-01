<?php

namespace App\Services;

use App\Enums\AiRequestStatus;
use App\Enums\ApiErrorCode;
use App\Enums\PhotoReadingMode;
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
    public function read(User $user, #[SensitiveParameter] string $jpeg, PhotoReadingMode $mode = PhotoReadingMode::Normal): array
    {
        $this->access->ensureAvailableTo($user);
        $reading = $this->start($user, $mode);
        $recordUsage = function (?int $inputTokens, ?int $outputTokens, float $costYen) use ($reading): void {
            $reading->update(['input_tokens' => $inputTokens, 'output_tokens' => $outputTokens, 'cost_yen' => $costYen]);
        };

        // 読み取りは長くかかるので、本人の行をロックしたまま待たない（ほかの操作を止めないため）
        try {
            $candidates = $this->normalizer->normalize($this->reader->read($jpeg, $mode, $recordUsage));
        } catch (Throwable $e) {
            // D-309：答えを渡せなかった回は、回数に数えない。かかった費用は残す
            $reading->update(['status' => AiRequestStatus::Failed, 'is_counted' => false]);

            throw $e instanceof PhotoReadingFailedException
                ? new ApiException(ApiErrorCode::AiReadFailed, '読み取れませんでした。もう一度お試しください。')
                : $e;
        }
        // 項目がなかった・文字を読めなかった回も、答えは届いている
        $reading->update(['status' => AiRequestStatus::Succeeded]);

        return ['reading_id' => $reading->id, ...$candidates];
    }

    /**
     * D-309：1人1件ずつ。前の読み取りが終わっていない・上限に達しているなら断り、そうでなければ今回の行を「読み取り中」で足す。
     * 回数と見込みの額は、送る前に入れておく。途中で止まっても、送ったかもしれない分を数え漏らさないため。
     * 月の初めての読み取りが別の人と重なると、今月の行のロックで待ち合うことがあるので、DBが止めた側をやり直す。
     */
    private function start(User $user, PhotoReadingMode $mode): AiRequest
    {
        return DB::transaction(function () use ($user, $mode): AiRequest {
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

            $this->access->ensureWithinLimits($user, $this->reader, $mode);

            return $user->aiRequests()->create([
                'feature' => AiRequest::FEATURE_LIST_PHOTO,
                'status' => AiRequestStatus::Processing,
                'provider' => $this->reader->provider(),
                'model' => $this->reader->model($mode),
                'is_counted' => $this->reader->isCounted(),
                'estimated_cost_yen' => $this->reader->estimatedCostYen($mode),
                // 仮の読み取りは費用がかからないと分かっている。ほかは、使用量が分かるまで空にする
                'cost_yen' => $this->reader->isCounted() ? null : 0,
            ]);
        }, 3);
    }
}
