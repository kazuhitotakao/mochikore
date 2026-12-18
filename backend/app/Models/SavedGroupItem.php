<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-172：よく使うグループの中の項目。名前と順番だけを持ち、リストの持ち物とはつながらない。
 */
#[Fillable(['name', 'sort_order'])]
class SavedGroupItem extends Model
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
