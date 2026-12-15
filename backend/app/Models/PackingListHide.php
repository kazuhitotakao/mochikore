<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * D-238：利用者が一覧から非表示にしたリスト（行があれば非表示）。自分のリスト一覧（API-05）で is_hidden を返す。
 * 共同編集のリストも人ごとに持ち、ほかのメンバーの一覧は変えない。
 */
#[Fillable(['user_id', 'packing_list_id'])]
class PackingListHide extends Model {}
