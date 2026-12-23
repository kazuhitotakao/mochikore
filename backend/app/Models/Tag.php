<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * D-82：公開リストに付けるタグ。初期タグ（TagSeeder）と利用者が入れたタグを同じ表に持つ。
 * 名前は最初に登録された書き方で出し、同じタグかは normalized_name で見分ける。使われた数は持たず、読むたびに数える。
 */
#[Fillable(['name', 'normalized_name', 'is_initial', 'common_sort_order'])]
class Tag extends Model
{
    // 1つの公開リストに付けられる数と、1タグの文字数
    public const MAX_PER_LIST = 5;

    public const MAX_LENGTH = 20;

    // 人気タグ：同じカテゴリーの一般公開リストで、この人数以上が使っているタグ
    public const POPULAR_USERS = 5;

    // 公開リスト一覧の「タグで探す」のおすすめ（人気と初期タグを合わせて）と、入力したときの候補の数
    public const SUGGESTIONS = 8;

    // 「タグを選択」の画面のカテゴリー関連のおすすめ。利用者の指示：一覧が画面の高さいっぱいになったので8件から増やす（共通タグは切らない）
    public const PICKER_SUGGESTIONS = 20;

    public const CANDIDATES = 10;

    // 空白・改行・「#」は使えない。全角の「＃」も同じタグの文字になるので一緒に拒否する
    public const NAME_PATTERN = '/\A[^\s\p{Z}\p{Cc}#＃]+\z/u';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'is_initial' => 'boolean',
        ];
    }

    /**
     * 同じタグかを見分ける文字。全角と半角・大文字と小文字・ひらがなとカタカナの違いをまとめ、
     * 漢字とかなの違いは残す（D-82）。本番に intl があるか分からないので mbstring だけで作る。
     * 半角カナを全角にしてからひらがなにするため、mb_convert_kana は2回に分ける（1回では半角カナが残る）。
     */
    public static function normalize(string $name): string
    {
        $width = mb_convert_kana($name, 'KVas', 'UTF-8');
        $kana = mb_convert_kana($width, 'c', 'UTF-8');

        // mb_convert_kana が変えない「ヴ」「ヵ」「ヶ」と全角の4つの記号も、画面の判定（tagKey）とそろえてまとめる
        return mb_strtolower(strtr($kana, [
            'ヴ' => 'ゔ', 'ヵ' => 'ゕ', 'ヶ' => 'ゖ',
            '＂' => '"', '＇' => "'", '＼' => '\\', '～' => '~',
        ]), 'UTF-8');
    }

    /**
     * @return BelongsToMany<PublicList, $this>
     */
    public function publicLists(): BelongsToMany
    {
        return $this->belongsToMany(PublicList::class, 'public_list_tags');
    }
}
