<?php

namespace App\Models;

use App\Enums\GroupCheckMode;
use Database\Factories\SavedGroupFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * よく使うグループ（D-102）。グループ名とチェックの動き（D-122）をカテゴリー1つで保存する。
 * リストの内容（SC-07）から保存したときは、中の項目の名前と順番も持つ（D-172）。
 * リスト・グループとはつながらず、リストへ足すときは名前・設定・中の項目を複製する。
 */
#[Fillable(['name', 'category_id', 'check_mode'])]
class SavedGroup extends Model
{
    /** @use HasFactory<SavedGroupFactory> */
    use HasFactory;

    // D-102：1人100件まで
    public const MAX_PER_USER = 100;

    // D-172：中の項目は200件まで（一度に足せる件数、API-34・74 と同じ）
    public const MAX_ITEMS = 200;

    /**
     * D-122：DBの既定値と同じ「通常」。
     *
     * @var array<string, mixed>
     */
    protected $attributes = ['check_mode' => GroupCheckMode::Normal->value];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'check_mode' => GroupCheckMode::class,
        ];
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * @return BelongsTo<Category, $this>
     */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    /**
     * D-172：中の項目。保存した順に並べる。
     *
     * @return HasMany<SavedGroupItem, $this>
     */
    public function items(): HasMany
    {
        return $this->hasMany(SavedGroupItem::class)->orderBy('sort_order')->orderBy('id');
    }
}
