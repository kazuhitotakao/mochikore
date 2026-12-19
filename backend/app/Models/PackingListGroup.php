<?php

namespace App\Models;

use App\Enums\GroupCheckMode;
use Database\Factories\PackingListGroupFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * リスト内の任意の分類（D-56）。リストの用途であるカテゴリー（Category）とは別物。
 */
#[Fillable(['name', 'sort_order', 'is_checked', 'check_mode', 'is_hidden'])]
class PackingListGroup extends Model
{
    /** @use HasFactory<PackingListGroupFactory> */
    use HasFactory;

    // D-57：1リスト0〜20グループ
    public const MAX_PER_LIST = 20;

    // D-57：グループ名に使えない予約名
    public const RESERVED_NAME = '未分類';

    /**
     * D-122：DBの既定値と同じ「通常」。作った直後のモデルでも、読み直さずに設定を返せるようにする。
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
            'sort_order' => 'integer',
            'is_checked' => 'boolean',
            'check_mode' => GroupCheckMode::class,
            // D-250：非表示にしたグループ。中の項目もまとめて隠れる。共同編集のメンバーにも同じに隠す
            'is_hidden' => 'boolean',
            // D-236：「自分だけ」のグループの持ち主。Fillable には入れず、作る・切り替える処理だけが変える
            'private_user_id' => 'integer',
        ];
    }

    /**
     * D-236：「自分だけ」のグループか（null は「みんなで共有」）。
     */
    public function isPrivate(): bool
    {
        return $this->private_user_id !== null;
    }

    /**
     * D-236：この人に見えるグループか。ほかのメンバーの「自分だけ」のグループは、ないものとして扱う。
     */
    public function isVisibleTo(User $user): bool
    {
        return $this->private_user_id === null || $this->private_user_id === $user->id;
    }

    /**
     * D-236：「みんなで共有」のグループと、この人の「自分だけ」のグループに絞る。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        $query->where(fn (Builder $visible) => $visible
            ->whereNull('private_user_id')
            ->orWhere('private_user_id', $user->id));
    }

    /**
     * D-236：「みんなで共有」のグループだけに絞る（公開・限定公開・ほかの人へのコピーに写すもの）。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeShared(Builder $query): void
    {
        $query->whereNull('private_user_id');
    }

    /**
     * D-250：非表示にしていないグループに絞る。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeShown(Builder $query): void
    {
        $query->where('is_hidden', false);
    }

    /**
     * @return BelongsTo<PackingList, $this>
     */
    public function packingList(): BelongsTo
    {
        return $this->belongsTo(PackingList::class);
    }
}
