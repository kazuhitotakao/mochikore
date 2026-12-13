<?php

namespace App\Models;

use Database\Factories\PackingListItemFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * 持ち物。D-35：削除は一時削除にして、同じ内容画面の間は同じidのまま戻せるようにする。
 */
#[Fillable(['name', 'memo', 'is_checked', 'sort_order'])]
class PackingListItem extends Model
{
    /** @use HasFactory<PackingListItemFactory> */
    use HasFactory, SoftDeletes;

    public const TRASH_RETENTION_DAYS = 7;

    /**
     * D-97：1つのリストの削除していない持ち物の安全上限。画面には出さず、届いたときだけ断る（D-34）。
     */
    public const MAX_PER_LIST = 2000;

    /**
     * D-97：1人が1時間に増やせる持ち物の件数（追加・まとめて追加・戻す）。
     */
    public const MAX_ADDED_PER_HOUR = 1000;

    /**
     * D-161：貼り付けた文から一度に追加できる項目の数（API-74、V-34）。
     */
    public const MAX_PASTED = 200;

    /**
     * D-122：チェックを付けてからこの秒数のうちに1件ずつ外したら、押し間違いとして付ける前の日時へ戻す。
     */
    public const CHECK_CORRECTION_SECONDS = 60;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'is_checked' => 'boolean',
            // D-122：最後にチェックを付けた日時と、その1つ前。Fillable には入れず、チェックの処理だけが変える
            'last_checked_at' => 'datetime',
            'previous_checked_at' => 'datetime',
            // D-130：最後にチェックを付けた人と、その1つ前（日時と組で持つ）。Fillable には入れず、チェックの処理だけが変える
            'checked_by' => 'integer',
            'previous_checked_by' => 'integer',
            // D-223：最後に追加した人・名前かメモを変えた人。Fillable には入れず、追加と名前・メモの変更の処理だけが変える
            'edited_by' => 'integer',
            'sort_order' => 'integer',
        ];
    }

    /**
     * @return BelongsTo<PackingList, $this>
     */
    public function packingList(): BelongsTo
    {
        return $this->belongsTo(PackingList::class);
    }
}
