<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-136：公開用の写しの項目。繰り返し利用の設定は写し、チェック状態と日時は持たない。
 */
#[Fillable(['group_id', 'name', 'memo', 'sort_order', 'is_repeating'])]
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
            'is_repeating' => 'boolean',
        ];
    }
}
