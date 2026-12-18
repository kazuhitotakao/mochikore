<?php

namespace App\Enums;

// D-122：旧グループの種類。D-243 で項目ごとの is_repeating に移した。旧クライアントとの互換用に残し、画面は使わない。
enum GroupCheckMode: string
{
    // チェックしたら隠す（D-94）
    case Normal = 'normal';
    // 旧「繰り返し利用」のグループ。中の項目は移行で is_repeating をオンにした（D-243）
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
