<?php

namespace App\Services;

use App\Enums\PhotoReadingMode;
use App\Exceptions\PhotoReadingFailedException;
use Closure;
use SensitiveParameter;

/**
 * 写真1枚を渡すと、書いてある項目の候補が返る部品（F-53）。外部のAIとのやりとりは、これを実装するクラスだけに書く（D-310）。
 */
interface PhotoReader
{
    /**
     * 読み取るAIの会社。利用の記録（ai_requests）に残す。
     */
    public function provider(): string;

    /**
     * 読み取るAIのモデル。「くわしく読む」では、よく読めるモデルに替える（D-311）。なければ null。
     */
    public function model(PhotoReadingMode $mode): ?string;

    /**
     * 回数と費用に数え、上限で止めるか（D-309）。外部へ送らない仮の読み取りだけが false。
     */
    public function isCounted(): bool;

    /**
     * D-309：その読み方で、1回にかかる費用の見込み（円）。送る前に月の額を確かめるのに使うので、少なく見積もらない。
     */
    public function estimatedCostYen(PhotoReadingMode $mode): float;

    /**
     * 返すのは、まだ確かめていない答え。形・文字数・件数・カテゴリーは PhotoReadingNormalizer が確かめてから画面へ返す。
     *
     * 使用量と費用が分かったら、答えの中身を確かめる前に $recordUsage を呼ぶ。この後で失敗しても、かかった費用を残すため（D-309）。
     * 費用がかからなかったと分かる失敗では、0 を渡す。分からなければ呼ばない（見込みの額で数える）。
     *
     * @param  Closure(int|null $inputTokens, int|null $outputTokens, float $costYen): void  $recordUsage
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
    public function read(#[SensitiveParameter] string $jpeg, PhotoReadingMode $mode, Closure $recordUsage): array;
}
