<?php

namespace App\Models;

use App\Enums\ListSort;
use Database\Factories\PackingListFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * リスト。用途はカテゴリー（Category）、リスト内の任意の分類はグループ（PackingListGroup）。
 * D-260：削除は「元に戻す」ために一時削除（SoftDeletes）にし、次の日の0時の整理で完全に消す。
 * 一時削除したリストは、所有者を含めて誰にも見せない（DBの表を直接読むときも deleted_at を確かめる）。
 */
#[Fillable(['title', 'description', 'category_id', 'is_recurring'])]
class PackingList extends Model
{
    /** @use HasFactory<PackingListFactory> */
    use HasFactory, SoftDeletes;

    // D-50：非公開・公開・コピーしたリストをすべて数える。D-260：一時削除したリストは数えず、戻すときに確かめる
    public const MAX_PER_USER = 100;

    // D-260：一時削除したリスト・抜けたメンバーを、整理で完全に消すまでの最短の時間（分）。
    // 0時の直前に消したものを、「元に戻す」が出ている間に消さないため
    public const TRASH_GRACE_MINUTES = 10;

    // D-114：限定公開のリンクの文字数（英数字）
    public const SHARE_TOKEN_LENGTH = 32;

    // D-119：共同編集は、所有者を入れて1リスト10人まで
    public const MAX_PEOPLE = 10;

    // D-266：表示名に添える丸の色の数。同じリストの中で、この人数までは色が重ならない
    public const MEMBER_COLORS = 6;

    // D-119：招待リンクの文字数（英数字）と、作ってから切れるまでの日数
    public const INVITE_TOKEN_LENGTH = 32;

    public const INVITE_LIFETIME_DAYS = 7;

    // D-117・V-25：公開リスト一覧（API-15）の並び順。省略したときは PublicListService::defaultSort で決める（D-208）
    public const SORT_NEWEST = 'newest';

    public const SORT_MOST_COPIED = 'most_copied';

    public const PUBLIC_SORTS = [self::SORT_NEWEST, self::SORT_MOST_COPIED];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'moderated_at' => 'datetime',
            'invite_expires_at' => 'datetime',
            'grouping_revision' => 'integer',
            // D-286：null（選んでいない）はそのまま残す。今の設定は isRecurring() で読む
            'is_recurring' => 'boolean',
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
     * 削除済み（SoftDeletes）の持ち物は含まない。
     *
     * @return HasMany<PackingListItem, $this>
     */
    public function items(): HasMany
    {
        return $this->hasMany(PackingListItem::class);
    }

    /**
     * @return HasMany<PackingListGroup, $this>
     */
    public function groups(): HasMany
    {
        return $this->hasMany(PackingListGroup::class);
    }

    /**
     * 共同編集のメンバー（編集者）。所有者は含まない（D-119）。
     *
     * @return HasMany<PackingListMember, $this>
     */
    public function members(): HasMany
    {
        return $this->hasMany(PackingListMember::class);
    }

    /**
     * D-218：このリストをピン留めした人（人ごと）。一覧では本人の行だけを見る。
     *
     * @return HasMany<PackingListPin, $this>
     */
    public function pins(): HasMany
    {
        return $this->hasMany(PackingListPin::class);
    }

    /**
     * D-238：このリストを一覧から非表示にした人（人ごと）。一覧では本人の行だけを見る。
     *
     * @return HasMany<PackingListHide, $this>
     */
    public function hides(): HasMany
    {
        return $this->hasMany(PackingListHide::class);
    }

    /**
     * D-136：公開用の写し。公開中のリストだけにある。
     *
     * @return HasOne<PublicList, $this>
     */
    public function publicList(): HasOne
    {
        return $this->hasOne(PublicList::class);
    }

    /**
     * D-136：公開中か。packing_lists に列は持たず、公開用の写しがあるかで決める。
     * 一覧では withExists('publicList as is_public') で読んでおき、1件ずつ数えない。
     *
     * @return Attribute<bool, never>
     */
    protected function isPublic(): Attribute
    {
        return Attribute::get(function (mixed $value): bool {
            if ($value !== null) {
                return (bool) $value;
            }

            return $this->relationLoaded('publicList')
                ? $this->publicList !== null
                : $this->publicList()->exists();
        });
    }

    /**
     * D-119：所有者か、共同編集のメンバーとして使えるリストに絞る。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeAccessibleBy(Builder $query, User $user): void
    {
        $query->where(fn (Builder $own) => $own
            ->where('user_id', $user->id)
            ->orWhereHas('members', fn (Builder $member) => $member->where('user_id', $user->id)));
    }

    /**
     * D-170：自分のリスト一覧（API-05）の並び順にする。「自分で並べた順」の位置（sort_order）も一緒に読み、
     * まだ並べていないリストは null にする。
     * D-218：本人がピン留めしたリスト（is_pinned）は、並び順にかかわらず先頭にまとめる。
     * ピン留めしたリストどうし・ほかのリストどうしは、選んだ並び順のまま。
     *
     * @param  Builder<$this>  $query
     */
    public function scopeInIndexOrder(Builder $query, User $user, ListSort $sort): void
    {
        $query->addSelect(['sort_order' => PackingListSortOrder::select('sort_order')
            ->whereColumn('packing_list_id', 'packing_lists.id')
            ->where('user_id', $user->id)])
            ->withExists(['pins as is_pinned' => fn (Builder $pins) => $pins->where('user_id', $user->id)])
            // D-238：非表示のリストも同じ並びのまま返し、画面が一覧の下の「非表示のリスト」に分ける
            // （手動の位置を全部のリストで保存し直せるように、API-78 には非表示のリストも送る）
            ->withExists(['hides as is_hidden' => fn (Builder $hides) => $hides->where('user_id', $user->id)])
            ->orderByDesc('is_pinned');

        match ($sort) {
            // D-24：同じ日時なら新しく作った順。古い順はその逆
            ListSort::UpdatedNewest => $query->orderByDesc('updated_at')->orderByDesc('id'),
            ListSort::UpdatedOldest => $query->orderBy('updated_at')->orderBy('id'),
            ListSort::CreatedNewest => $query->orderByDesc('created_at')->orderByDesc('id'),
            ListSort::CreatedOldest => $query->orderBy('created_at')->orderBy('id'),
            // まだ並べていないリスト（null）を上に、更新が新しい順で出す（新しく作った・参加したリストが上に来る）。
            // 並べたリストは位置の順。MySQL は昇順で null を先に並べる
            ListSort::Custom => $query->orderBy('sort_order')->orderByDesc('updated_at')->orderByDesc('id'),
        };
    }

    /**
     * D-286：くり返し使うリストか。チェックの履歴から「いつもの」・そろそろ必要な項目を出す（普段の間隔も計算する）。
     * 利用者が選んでいなければ（列が null）、カテゴリーの初期設定（買い物だけオン）に従う。
     * 列の is_recurring は選んだ値そのもの（null・true・false）なので、今の設定はこのメソッドで読む。
     * 選んでいないリストではカテゴリーを読むので、一覧で呼ぶときは先に with('category') で読んでおく（N+1 にしない）。
     * カテゴリーを変えた後は、load('category') で読み直してから呼ぶ。
     */
    public function isRecurring(): bool
    {
        return $this->is_recurring ?? $this->loadMissing('category')->category->isRecurringByDefault();
    }

    public function isOwnedBy(User $user): bool
    {
        return $this->user_id === $user->id;
    }

    /**
     * D-119：所有者か、共同編集のメンバーか。
     */
    public function isAccessibleBy(User $user): bool
    {
        return $this->isOwnedBy($user) || $this->members()->where('user_id', $user->id)->exists();
    }

    /**
     * D-119：止めていない、期限内の招待リンクがあるか。
     */
    public function hasValidInvite(): bool
    {
        return $this->invite_token !== null && $this->invite_expires_at?->isFuture() === true;
    }

    /**
     * D-119：共同編集中（メンバーがいる、または有効な招待リンクがある）は、公開・リンクで共有と両立させない。
     */
    public function isCollaborative(): bool
    {
        return $this->hasValidInvite() || $this->members()->exists();
    }

    /**
     * D-130・D-223：チェックした人・追加・変えた人の表示名を返す応答（API-07・10・11・34・37・74・76）のために、メンバーの数を読み、
     * メンバーがいるときだけ所有者とメンバーも読む（個人用のリストでは表示名を返さない）。
     */
    public function loadMemberNames(): static
    {
        $this->loadCount('members');
        if ($this->members_count > 0) {
            $this->loadMissing(['user', 'members.user']);
        }

        return $this;
    }
}
