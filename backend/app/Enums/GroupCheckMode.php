<?php

namespace App\Enums;

// D-122・D-232：グループごとのチェックの動き。項目自身の設定は別に持つ。
enum GroupCheckMode: string
{
    // チェックしたら隠す（D-94）
    case Normal = 'normal';
    // チェックしたら隠し、表示中は前回のチェック日を出す。チェックは利用者が外す
    case Repeat = 'repeat';

    /**
     * 入力チェック（V-29）で受け付ける値。
     *
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
