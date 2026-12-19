<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * D-249：繰り返し利用の項目にチェックを付けた日時と付けた人の履歴（1回分）。
 * 書くのは CheckHistoryService だけ。項目ごとに新しい順で MAX_PER_ITEM 件まで残す。
 */
class PackingListItemCheck extends Model
{
    /**
     * D-249（利用者が案から選んだ）：1つの項目に残す履歴の件数。これより古いものは消す。
     */
    public const MAX_PER_ITEM = 10;

    public $timestamps = false;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'checked_at' => 'datetime',
            'checked_by' => 'integer',
        ];
    }

    /**
     * @return BelongsTo<PackingListItem, $this>
     */
    public function item(): BelongsTo
    {
        return $this->belongsTo(PackingListItem::class, 'packing_list_item_id');
    }
}
