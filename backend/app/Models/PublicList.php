<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Scope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * D-196：公開用の写し。公開した時点のリストの内容を持ち、
 * 元のリストを変えても変わらない。公開リスト一覧・詳細・コピー・取り込み・通報はこの写しを使う。
 * チェック状態・前回チェックした日・チェックした人などの個人の利用状況は持たない。
 */
#[Fillable(['user_id', 'title', 'description', 'category_id', 'published_at', 'content_updated_at', 'show_display_name'])]
class PublicList extends Model
{
    // D-200：1人が持てる公開リストの数（元のリストの上限 D-50 と同じ）。元のリストを消しても公開は残るので、別に数える
    public const MAX_PER_USER = 100;

    // D-207：公開リストが全体でこの数以上になったら、公開リスト一覧のカテゴリーの選択に件数を出す。
    // 少ないうちは「0件」が並んでさびしく見えるので出さない（利用者の決定）
    public const CATEGORY_COUNTS_FROM = 100;

    // D-208：この人数以上にコピーされた公開リストが、一覧の1ページ分（20件）そろったら、並び順を選んでいないときの並びを
    // よくコピーされている順にする。少ないうちは1〜2人の差で上が決まり、新しい公開リストが見られにくいので、新しい順のままにする
    // （利用者の決定）
    public const DEFAULT_MOST_COPIED_COPIES = 3;

    public const DEFAULT_MOST_COPIED_LISTS = 20;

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
            'show_display_name' => 'boolean',
        ];
    }

    #[Scope]
    protected function listed(Builder $query): void
    {
        // D-48・D-196：元があれば運営の非公開も確認し、元が消えていれば公開内容だけで判断する。
        // D-260：元を削除して整理を待っている間も、完全に消えた後と同じく公開内容は出したままにする
        $query->where(fn (Builder $listed) => $listed->whereNull('packing_list_id')
            ->orWhereHas('packingList', fn (Builder $list) => $list->withTrashed()->whereNull('moderated_at')));
    }

    public function resolveRouteBindingQuery($query, $value, $field = null)
    {
        return parent::resolveRouteBindingQuery($query, $value, $field)->listed();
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

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * @return HasMany<PublicListGroup, $this>
     */
    public function groups(): HasMany
    {
        return $this->hasMany(PublicListGroup::class);
    }

    /**
     * @return HasMany<PublicListItem, $this>
     */
    public function items(): HasMany
    {
        return $this->hasMany(PublicListItem::class);
    }

    /**
     * D-82：付けたタグを、選んだ順に読む。
     *
     * @return BelongsToMany<Tag, $this>
     */
    public function tags(): BelongsToMany
    {
        return $this->belongsToMany(Tag::class, 'public_list_tags')->withPivot('sort_order')->orderByPivot('sort_order');
    }

    /**
     * @return HasMany<PublicListLike, $this>
     */
    public function likes(): HasMany
    {
        return $this->hasMany(PublicListLike::class);
    }

    /**
     * @return HasMany<PublicListCopy, $this>
     */
    public function copies(): HasMany
    {
        return $this->hasMany(PublicListCopy::class);
    }

    #[Scope]
    protected function withReactionCounts(Builder $query): void
    {
        // D-203：一覧・本人の一覧・詳細で、いいねとコピーした人の数を1件ずつ数えずにまとめて読む
        $query->withCount(['likes', 'copies']);
    }
}
