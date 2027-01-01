<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * 写真を読み取る側の失敗（つながらない・時間切れ・答えの形が違う）。画面へは 422 ai_read_failed で返す。
 * 写真・読み取った文字・AIの答えをログに残さないよう、理由の文も元の例外も受け取らない（D-310）。
 */
class PhotoReadingFailedException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('The photo could not be read.');
    }
}
