<?php

namespace App\Services;

use App\Exceptions\PhotoReadingFailedException;
use SensitiveParameter;

/**
 * 写真1枚を渡すと、書いてある項目の候補が返る部品（F-53）。外部のAIとのやりとりは、これを実装するクラスだけに書く（D-310）。
 */
interface PhotoReader
{
    /**
     * 返すのは、まだ確かめていない答え。形・文字数・件数・カテゴリーは PhotoReadingNormalizer が確かめてから画面へ返す。
     *
     * @return array{
     *     is_readable: bool,
     *     has_unread: bool,
     *     title: string|null,
     *     category: string|null,
     *     items: list<array{name: string, memo: string|null}>,
     *     groups: list<array{name: string, items: list<array{name: string, memo: string|null}>}>,
     * } is_readable は文字を読めたか、has_unread は読めない所があったか、category はカテゴリーの名前
     *
     * @throws PhotoReadingFailedException 読み取る側の失敗。写真や答えを含む例外は、このクラスの外へ出さない
     */
    public function read(#[SensitiveParameter] string $jpeg): array;
}
