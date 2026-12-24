<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-136：公開用の写しの項目。チェック状態と日時は持たない。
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
            // D-264：is_repeating（やめた「繰り返し利用」の設定）は、将来「いつもの買い物」で引き継げるよう列だけ残し、読み書きしない
        ];
    }
}
