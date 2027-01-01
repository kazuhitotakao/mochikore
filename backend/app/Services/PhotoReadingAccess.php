<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Enums\FakePhotoScene;
use App\Enums\PhotoReadingMode;
use App\Exceptions\ApiException;
use App\Models\AiRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * 写真の読み取り（F-53）を今使える人と、回数・費用の上限（D-309）。
 */
class PhotoReadingAccess
{
    /**
     * 外部のAI（Anthropic の Claude）での読み取り（AnthropicPhotoReader、D-310）。config/ai.php の設定の名前と同じにする。
     */
    public const ANTHROPIC_READER = 'anthropic';

    /**
     * 決まった見本を返すだけの仮の読み取り（FakePhotoReader）。外部のAIへは送らない（D-305）。
     */
    public const FAKE_READER = 'fake';

    /**
     * 仮の読み取りを動かしてよい環境。本番で AI_PHOTO_READER を設定しても、見本の項目を利用者に出さない。
     */
    private const FAKE_READER_ENVIRONMENTS = ['local', 'testing'];

    /**
     * 環境変数で許可した本人だけが使える。API-04・07 の can_use_ai で返し、画面は true のときだけ入口を出す。
     * 上限に達していても true のまま（入口を消さず、「読み取る」を押したときに理由を出す）。
     */
    public function isAvailableTo(User $user): bool
    {
        return $this->hasReader() && in_array($user->id, config('photo_reading.allowed_user_ids'), true);
    }

    /**
     * 仮の読み取りか。API-04・07 の is_fake_ai で返し、画面は「読み取る」の上の説明（SC-22-2）を、外部へ送らない文に替える。
     */
    public function isFake(): bool
    {
        return config('photo_reading.reader') === self::FAKE_READER;
    }

    /**
     * 入口を隠すだけにせず、API-99 でも断る（07_権限）。
     */
    public function ensureAvailableTo(User $user): void
    {
        if (! $this->isAvailableTo($user)) {
            throw new ApiException(ApiErrorCode::AiUnavailable, '写真の読み取りは今使えません。');
        }
    }

    /**
     * 今日の回数・今月の費用の上限。日と月は日本時間（アプリの時刻）で区切る。
     * 同時に送られても超えないよう、本人の行をロックした中で呼び、同じトランザクションで今回の行を足す。
     * 「くわしく読む」も同じ1回と数える。費用は高いので、ふだんの読み取りより先に月の額に届く（D-311）。
     */
    public function ensureWithinLimits(User $user, PhotoReader $reader, PhotoReadingMode $mode): void
    {
        if (! $reader->isCounted()) {
            $this->ensureSceneIsWithinLimits($mode);

            return;
        }

        $readToday = $user->aiRequests()
            ->where('is_counted', true)
            ->where('created_at', '>=', now()->startOfDay())
            ->count();
        if ($readToday >= config('photo_reading.daily_limit_per_user')) {
            throw $this->dailyLimitReached();
        }

        // 月の額は全員の合計なので、本人の行のロックでは足りない。今月の行とその後ろをロックし、
        // ほかの人が同時に送った読み取りは、こちらが行を足し終わるまで待たせる
        $spentThisMonth = (float) AiRequest::where('created_at', '>=', now()->startOfMonth())
            ->lockForUpdate()
            // 実際の費用が分からない回（読み取り中も）は、見込みの額で数える
            ->sum(DB::raw('COALESCE(cost_yen, estimated_cost_yen)'));
        // 表と同じ小数4桁にそろえ、ちょうど上限の額を小数の誤差で断らない
        if (round($spentThisMonth + $reader->estimatedCostYen($mode), 4) > config('photo_reading.monthly_limit_yen')) {
            throw $this->monthlyLimitReached($mode);
        }
    }

    /**
     * 読み取れる設定になっているか。環境変数の書き忘れ・書き間違いのときは、入口を出さない。
     */
    private function hasReader(): bool
    {
        return match (config('photo_reading.reader')) {
            self::ANTHROPIC_READER => AnthropicPhotoReader::isConfigured(),
            self::FAKE_READER => app()->environment(self::FAKE_READER_ENVIRONMENTS),
            default => false,
        };
    }

    /**
     * 仮の読み取りは数えないので上限に達しない。断ったときの画面は、場面（FakePhotoScene）を選んで確かめる。
     */
    private function ensureSceneIsWithinLimits(PhotoReadingMode $mode): void
    {
        match (FakePhotoScene::current()) {
            FakePhotoScene::DailyLimit => throw $this->dailyLimitReached(),
            FakePhotoScene::MonthlyLimit => throw $this->monthlyLimitReached($mode),
            default => null,
        };
    }

    private function dailyLimitReached(): ApiException
    {
        return new ApiException(
            ApiErrorCode::TooManyRequests,
            '今日の読み取りは上限に達しました。明日またお試しください。',
            (int) ceil(now()->diffInSeconds(now()->addDay()->startOfDay())),
        );
    }

    private function monthlyLimitReached(PhotoReadingMode $mode): ApiException
    {
        return new ApiException(ApiErrorCode::AiUnavailable, match ($mode) {
            PhotoReadingMode::Normal => '今月の読み取りは上限に達しました。来月またお試しください。',
            // D-311：ふだんの読み取りは、まだ使えることがある
            PhotoReadingMode::Detailed => '今月の「くわしく読む」は上限に達しました。来月またお試しください。',
        });
    }
}
