<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-218：利用者がピン留めしたリスト（行があればピン留め中）。自分のリスト一覧（API-05）で先頭にまとめる。
 * 共同編集のリストも人ごとに持ち、ほかのメンバーの一覧は変えない。
 */
#[Fillable(['user_id', 'packing_list_id'])]
class PackingListPin extends Model {}
