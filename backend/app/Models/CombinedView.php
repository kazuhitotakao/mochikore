<?php

namespace App\Models;

use App\Enums\ListSort;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * まとめ表示（D-124）。選んだ複数のリストを1つの画面に並べるための、本人だけの名前と並び。
 * 持ち物・グループ・チェックは元のリストのまま持ち、ここには写さない。共同編集のメンバーにも見せない。
 */
#[Fillable(['name'])]
class CombinedView extends Model
{
    // D-124：1人10件まで
    public const MAX_PER_USER = 10;

    // D-124：1つのまとめ表示に並べるリストは2〜5件
    public const MIN_LISTS = 2;

    public const MAX_LISTS = 5;

    /**
     * D-171：自分のリスト一覧（API-65）のまとめ表示の並び順にする。決まりはリスト一覧（PackingList::inIndexOrder、D-170）と同じ。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeInIndexOrder(Builder $query, ListSort $sort): void
    {
        match ($sort) {
            // D-24：同じ日時なら新しく作った順。古い順はその逆
            ListSort::UpdatedNewest => $query->orderByDesc('updated_at')->orderByDesc('id'),
            ListSort::UpdatedOldest => $query->orderBy('updated_at')->orderBy('id'),
            ListSort::CreatedNewest => $query->orderByDesc('created_at')->orderByDesc('id'),
            ListSort::CreatedOldest => $query->orderBy('created_at')->orderBy('id'),
            // まだ並べていないまとめ表示（null）を上に、更新が新しい順で出す（新しく作ったものが上に来る）。
            // 並べたものは位置の順。MySQL は昇順で null を先に並べる
            ListSort::Custom => $query->orderBy('sort_order')->orderByDesc('updated_at')->orderByDesc('id'),
        };
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * 並べるリスト（選んだ順）。見られなくなったリストを含むことがあるので、返すときは
     * PackingList::accessibleBy で絞る（D-124）。
     *
     * @return BelongsToMany<PackingList, $this>
     */
    public function lists(): BelongsToMany
    {
        return $this->belongsToMany(PackingList::class, 'combined_view_lists')
            ->withPivot('sort_order')
            ->withTimestamps()
            ->orderByPivot('sort_order')
            ->orderByPivot('id');
    }
}
