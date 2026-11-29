<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * D-136：公開用の写し。公開した時点（または公開内容を更新した時点）のリストの内容を持ち、
 * 元のリストを変えても変わらない。公開リスト一覧・詳細・コピー・取り込み・通報はこの写しを使う。
 * チェック状態・前回チェックした日・チェックした人などの個人の利用状況は持たない。
 */
#[Fillable(['title', 'description', 'category_id', 'published_at', 'content_updated_at'])]
class PublicList extends Model
{
    // 元のリスト1件に写しは1件まで。URL・通報・運営の非公開を元のリストの番号で扱うため、主キーにする
    protected $primaryKey = 'packing_list_id';

    public $incrementing = false;

    // 日時は最初に公開した日時（published_at）と公開内容を保存した日時（content_updated_at）だけを持つ
    public $timestamps = false;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'published_at' => 'datetime',
            'content_updated_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<PackingList, $this>
     */
    public function packingList(): BelongsTo
    {
        return $this->belongsTo(PackingList::class);
    }

    /**
     * @return BelongsTo<Category, $this>
     */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /**
     * @return HasMany<PublicListGroup, $this>
     */
    public function groups(): HasMany
    {
        return $this->hasMany(PublicListGroup::class, 'packing_list_id');
    }

    /**
     * @return HasMany<PublicListItem, $this>
     */
    public function items(): HasMany
    {
        return $this->hasMany(PublicListItem::class, 'packing_list_id');
    }
}
