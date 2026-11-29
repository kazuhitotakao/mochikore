<?php

namespace App\Models;

use App\Enums\GroupCheckMode;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-136：公開用の写しのグループ。名前・並び順・チェックの動き（D-122）だけを持つ。
 */
#[Fillable(['name', 'sort_order', 'check_mode'])]
class PublicListGroup extends Model
{
    public $timestamps = false;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            // D-122：チェックの動き（元のリストのグループと同じ型）
            'check_mode' => GroupCheckMode::class,
        ];
    }
}
