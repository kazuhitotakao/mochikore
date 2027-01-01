<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Enums\FakePhotoScene;
use App\Exceptions\ApiException;

/**
 * 写真の読み取り（F-53）を今使えるか。API-04・07 の can_use_ai で返し、画面は true のときだけ入口を出す（D-309）。
 */
class PhotoReadingAccess
{
    /**
     * 決まった見本を返すだけの仮の読み取り（FakePhotoReader）。外部のAIへは送らない（D-305）。
     */
    public const FAKE_READER = 'fake';

    /**
     * 仮の読み取りを動かしてよい環境。本番で AI_PHOTO_READER を設定しても、見本の項目を利用者に出さない。
     */
    private const FAKE_READER_ENVIRONMENTS = ['local', 'testing'];

    /**
     * 外部のAIはまだ選んでいないので、仮の読み取りのほかは使えないものとして扱う（D-305）。
     */
    public function isAvailable(): bool
    {
        return config('photo_reading.reader') === self::FAKE_READER
            && app()->environment(self::FAKE_READER_ENVIRONMENTS);
    }

    /**
     * 入口を隠すだけにせず、API-99 でも断る（07_権限）。
     */
    public function ensureAvailable(): void
    {
        if (! $this->isAvailable()) {
            throw new ApiException(ApiErrorCode::AiUnavailable, '写真の読み取りは今使えません。');
        }
    }

    /**
     * D-309：今日の回数・今月の費用の上限。仮の読み取りは数えないので、断ったときの画面は場面（FakePhotoScene）で確かめる。
     */
    public function ensureWithinLimits(): void
    {
        match (FakePhotoScene::current()) {
            FakePhotoScene::DailyLimit => throw new ApiException(
                ApiErrorCode::TooManyRequests,
                '今日の読み取りは上限に達しました。明日またお試しください。',
                // 日の区切りは日本時間（アプリの時刻）
                (int) ceil(now()->diffInSeconds(now()->addDay()->startOfDay())),
            ),
            FakePhotoScene::MonthlyLimit => throw new ApiException(
                ApiErrorCode::AiUnavailable,
                '今月の読み取りは上限に達しました。来月またお試しください。',
            ),
            default => null,
        };
    }
}
