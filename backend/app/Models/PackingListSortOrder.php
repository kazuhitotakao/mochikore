<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-170：「自分で並べた順」での、利用者ごとのリストの位置（小さいほど上）。
 * 共同編集のリストも人ごとに持つ。行のないリストは、まだ並べていないリストとして一覧の一番上に出す。
 */
#[Fillable(['user_id', 'packing_list_id', 'sort_order'])]
class PackingListSortOrder extends Model
{
    // D-170：並べられるのは、自分のリスト100件と参加しているリスト100件まで（D-50・D-119）
    public const MAX_LISTS = PackingList::MAX_PER_USER + User::MAX_JOINED_LISTS;
}
