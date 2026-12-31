<?php

namespace App\Services;

/**
 * 写真の読み取り（F-53）を今使えるか。API-04・07 の can_use_ai で返し、画面は true のときだけ入口を出す（D-309）。
 */
class PhotoReadingAccess
{
    /**
     * 決まった見本を返すだけの仮の読み取り。外部のAIへは送らない（D-305）。
     */
    private const FAKE_READER = 'fake';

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
}
