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
            // D-264：is_repeating（やめた「繰り返し利用」の設定）は、将来「いつもの買い物」で引き継げるよう列だけ残し、読み書きしない
        ];
    }
}
