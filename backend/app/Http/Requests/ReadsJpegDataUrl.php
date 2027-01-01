<?php

namespace App\Http\Requests;

/**
 * 画面が作り直した JPEG を、data URL の文字で受け取る入力の確認（V-32 本人の写真、V-50 読み取る写真）。
 * Next.js の窓口は文字の JSON だけを通すので、写真もファイルではなく文字で届く。
 */
trait ReadsJpegDataUrl
{
    private const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,';

    /**
     * 拡張子や送られた種類を信じず、中身の先頭と画像の大きさで確かめる。JPEG でない・容量を超えるときは null。
     *
     * @return array{bytes: string, width: int, height: int}|null
     */
    private function readJpeg(mixed $value, int $maxBytes): ?array
    {
        if (! is_string($value) || ! str_starts_with($value, self::JPEG_DATA_URL_PREFIX)) {
            return null;
        }

        $bytes = base64_decode(substr($value, strlen(self::JPEG_DATA_URL_PREFIX)), true);
        if ($bytes === false || $bytes === '' || strlen($bytes) > $maxBytes) {
            return null;
        }

        if ((new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) !== 'image/jpeg') {
            return null;
        }

        // 壊れた JPEG では警告が出るので抑え、読めなかったものとして断る
        $size = @getimagesizefromstring($bytes);
        if ($size === false || $size[2] !== IMAGETYPE_JPEG) {
            return null;
        }

        return ['bytes' => $bytes, 'width' => $size[0], 'height' => $size[1]];
    }

    /**
     * 中身の上限を base64 にした長さと、先頭の文字。これより長い文字は、読み解く前に断る。
     */
    private static function maxDataUrlLength(int $maxBytes): int
    {
        return strlen(self::JPEG_DATA_URL_PREFIX) + (int) ceil($maxBytes / 3) * 4;
    }
}
