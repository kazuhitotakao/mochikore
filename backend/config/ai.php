<?php

return [

    /*
    |--------------------------------------------------------------------------
    | laravel/ai の設定（F-53・D-310）
    |--------------------------------------------------------------------------
    |
    | 写真の読み取り（App\Services\AnthropicPhotoReader）が使う。送り先は Anthropic（Claude）だけにし、
    | laravel/ai が初めから持っているほかの会社の設定は置かない。会社を変えるときは、先に「読み取る」の上の説明（SC-22-2）と
    | プライバシーポリシー（SC-16）を直す。モデル・単価・使える人・上限は config/photo_reading.php にある。
    |
    */

    'default' => 'anthropic',

    'providers' => [

        'anthropic' => [
            'driver' => 'anthropic',
            'key' => env('ANTHROPIC_API_KEY'),
            'url' => 'https://api.anthropic.com/v1',
            // API の版。写真36枚で読み取りを比べたとき（D-310）と同じ。変えるときは、送る形と答えの形を確かめ直す
            'version' => '2026-10-21',
            // 省略すると、使わない機能（Webページの取得）の印が付くので、空にして送らない
            'anthropic_beta' => '',
        ],

    ],

];
