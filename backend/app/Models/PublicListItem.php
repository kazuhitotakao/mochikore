<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-136：公開用の写しの持ち物。名前・メモ（D-141）・所属（写しのグループ）・並び順だけを持ち、チェック状態は持たない。
 */
#[Fillable(['group_id', 'name', 'memo', 'sort_order'])]
class PublicListItem extends Model
{
    public $timestamps = false;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
        ];
    }
}
