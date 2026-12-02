<?php

namespace App\Enums;

// D-170：自分のリスト一覧（SC-05）の並び順。利用者ごとに users.list_sort に覚える。
// まとめ表示のカードの並び順（D-171、users.combined_view_sort）も同じ値を使う
enum ListSort: string
{
    // 更新が新しい順（D-24、初め）。同じ日時なら新しく作った順
    case UpdatedNewest = 'updated_newest';
    case UpdatedOldest = 'updated_oldest';
    case CreatedNewest = 'created_newest';
    case CreatedOldest = 'created_oldest';
    // 自分で並べた順。まだ並べていないリストは一番上に、更新が新しい順で出す
    case Custom = 'custom';

    /**
     * 入力チェック（V-37）で受け付ける値。
     *
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
