<?php

namespace App\Enums;

/**
 * 仮の読み取り（D-305）が返す場面。環境変数 AI_FAKE_SCENE で選ぶ（開発・テスト環境だけ）。
 */
enum FakePhotoScene: string
{
    // ふつうに読めた
    case Ok = 'ok';
    // 読めない所があった
    case Partial = 'partial';
    // 文字は読めたが、項目がない
    case NoItems = 'no_items';
    // 文字を読めない
    case Unreadable = 'unreadable';
    // 200件・20グループに収まらない
    case Many = 'many';
    // 同じ項目が2つ以上ある（D-307）
    case Duplicates = 'duplicates';
    // AI側の失敗
    case Error = 'error';
    // 時間がかかる
    case Slow = 'slow';
    // 今日の回数・今月の費用の上限に達している（D-309）
    case DailyLimit = 'daily_limit';
    case MonthlyLimit = 'monthly_limit';

    /**
     * 今の設定の場面。空なら、ふつうに読めた結果。知らない値は、別の場面で確かめてしまわないようエラーにする。
     */
    public static function current(): self
    {
        $scene = config('photo_reading.fake_scene');

        return $scene === null || $scene === '' ? self::Ok : self::from($scene);
    }
}
