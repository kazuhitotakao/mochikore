<?php

// 空欄は「設定していない」とみなす
$value = static function (string $name): ?string {
    $value = env($name);

    return $value === null || $value === '' ? null : (string) $value;
};

// 空欄なら既定値を使い、0 は「止める」として扱う
$limit = static fn (string $name, int $default): int => (int) ($value($name) ?? $default);

// 空欄なら既定値を使う。0 より大きい数でなければ null（費用を計算できないので、読み取りを止める）
$rate = static function (string $name, ?float $default) use ($value): ?float {
    $rate = $value($name) ?? $default;

    return is_numeric($rate) && $rate > 0 ? (float) $rate : null;
};

// 既定の単価を使うのは、既定のモデルのときだけ。モデルだけを変えて、前のモデルの単価で少なく数えないようにする
$model = static function (string $name, string $default, float $inputUsd, float $outputUsd) use ($value, $rate): array {
    $model = $value("{$name}_MODEL") ?? $default;

    return [
        'name' => $model,
        'input_usd' => $rate("{$name}_INPUT_USD", $model === $default ? $inputUsd : null),
        'output_usd' => $rate("{$name}_OUTPUT_USD", $model === $default ? $outputUsd : null),
    ];
};

return [

    /*
    |--------------------------------------------------------------------------
    | 写真の読み取り（F-53・D-305〜D-311）
    |--------------------------------------------------------------------------
    |
    | reader は、写真の文字を読み取るものの種類。空なら誰も使えず、画面にも入口を出さない。
    | anthropic は、外部のAI（Claude）へ写真を送って読み取る。キーと単価がそろっていなければ使えない。
    | fake は、決まった見本を返すだけの仮の読み取り（外部のAIへは送らない）。
    | 開発・テスト環境だけで動き、本番では設定しても使えない（App\Services\PhotoReadingAccess）。
    |
    */

    'reader' => env('AI_PHOTO_READER'),

    /*
    |--------------------------------------------------------------------------
    | 使える人（D-309）
    |--------------------------------------------------------------------------
    |
    | 利用者の番号（users.id）をカンマで区切って書く。空なら誰も使えない。番号でないものは無視する。
    |
    */

    'allowed_user_ids' => array_map('intval', array_filter(
        array_map('trim', explode(',', (string) env('AI_ALLOWED_USER_IDS'))),
        'ctype_digit',
    )),

    /*
    |--------------------------------------------------------------------------
    | 回数と費用の上限（D-309）
    |--------------------------------------------------------------------------
    |
    | 1人が1日に読み取れる回数と、全員を合わせた1か月の費用（円）。日と月は日本時間で区切る。
    | 仮の読み取りは、どちらにも数えない。
    |
    */

    'daily_limit_per_user' => $limit('AI_DAILY_LIMIT_PER_USER', 20),

    'monthly_limit_yen' => $limit('AI_MONTHLY_LIMIT_YEN', 100),

    /*
    |--------------------------------------------------------------------------
    | モデルと単価（D-309〜D-311）
    |--------------------------------------------------------------------------
    |
    | normal はふだんの読み取り、detailed は「くわしく読む」。単価は100万トークンあたりの米ドルで、yen_per_usd は1ドルの円。
    | 費用の記録と、今月の上限を確かめるのに使う。モデルを変えるときは、単価も一緒に書く。
    | 既定の単価は、2027-01-01 に公式の料金表で確かめた。
    |
    */

    'models' => [
        'normal' => $model('AI_PHOTO', 'claude-haiku-5-5', 0.1, 0.5),
        'detailed' => $model('AI_PHOTO_DETAILED', 'claude-sonnet-5-6', 2, 10),
    ],

    'yen_per_usd' => $rate('AI_USD_JPY', 165),

    /*
    |--------------------------------------------------------------------------
    | 仮の読み取りの場面
    |--------------------------------------------------------------------------
    |
    | reader が fake のときに、どの結果を返すか（App\Enums\FakePhotoScene）。空なら、ふつうに読めた結果（ok）。
    | 読めなかったとき・多すぎるとき・上限に達したときなどの画面を、外部のAIなしで確かめるために使う。
    |
    */

    'fake_scene' => env('AI_FAKE_SCENE'),

];
