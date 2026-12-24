<?php

namespace App\Models;

use Database\Factories\PackingListItemFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * 持ち物。D-35：削除は一時削除にして、同じ内容画面の間は同じidのまま戻せるようにする。
 */
#[Fillable(['name', 'memo', 'is_checked', 'is_hidden', 'sort_order'])]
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
     * D-245：1件ずつ外してからこの秒数のうちに付け直したら、外したのを取り消したとみなし、前の記録を残す。
     */
    public const CHECK_CORRECTION_SECONDS = 60;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'is_checked' => 'boolean',
            // D-264：is_repeating（やめた「繰り返し利用」の設定）は、将来「いつもの買い物」で引き継げるよう列だけ残し、読み書きしない
            // D-250：非表示にした項目。共同編集のメンバーにも同じに隠す
            'is_hidden' => 'boolean',
            // D-122：最後にチェックを付けた日時と、その1つ前。Fillable には入れず、チェックの処理だけが変える
            'last_checked_at' => 'datetime',
            'previous_checked_at' => 'datetime',
            // D-130：最後にチェックを付けた人と、その1つ前（日時と組で持つ）。Fillable には入れず、チェックの処理だけが変える
            'checked_by' => 'integer',
            'previous_checked_by' => 'integer',
            // D-245：1件ずつチェックを外した日時。Fillable には入れず、チェックの処理だけが変える。APIには返さない
            'unchecked_at' => 'datetime',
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

    /**
     * @return BelongsTo<PackingListGroup, $this>
     */
    public function group(): BelongsTo
    {
        return $this->belongsTo(PackingListGroup::class);
    }

    /**
     * D-249・D-264：項目にチェックを付けた履歴。
     *
     * @return HasMany<PackingListItemCheck, $this>
     */
    public function checks(): HasMany
    {
        return $this->hasMany(PackingListItemCheck::class);
    }

    /**
     * D-236：「自分だけ」のグループの項目か。グループに入っていない項目は「みんなで共有」。
     */
    public function isPrivate(): bool
    {
        return $this->group_id !== null && $this->loadMissing('group')->group?->isPrivate() === true;
    }

    /**
     * D-236：この人に見える項目か。ほかのメンバーの「自分だけ」のグループの項目は、ないものとして扱う。
     */
    public function isVisibleTo(User $user): bool
    {
        return $this->group_id === null || $this->loadMissing('group')->group?->isVisibleTo($user) !== false;
    }

    /**
     * D-236：グループに入っていない項目と、この人に見えるグループの項目に絞る。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        $query->whereDoesntHave('group', fn (Builder $group) => $group
            ->whereNotNull('private_user_id')
            ->where('private_user_id', '!=', $user->id));
    }

    /**
     * D-236：グループに入っていない項目と、「みんなで共有」のグループの項目に絞る。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeShared(Builder $query): void
    {
        $query->whereDoesntHave('group', fn (Builder $group) => $group->whereNotNull('private_user_id'));
    }

    /**
     * D-250：非表示にしていない項目で、非表示のグループにも入っていないもの（画面に見えている分）に絞る。
     * 公開・限定公開のリンク・未チェックの数・チェック済みの削除は、見えている分だけを扱う。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeShown(Builder $query): void
    {
        $query->where('is_hidden', false)
            ->whereDoesntHave('group', fn (Builder $group) => $group->where('is_hidden', true));
    }
}
