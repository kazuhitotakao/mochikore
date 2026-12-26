<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * リストの用途（11種類で固定、D-02・D-69・D-267）。リスト内のグループ（PackingListGroup）とは別物。
 * 利用者は追加・変更できず、CategorySeederだけで登録する。
 */
#[Fillable(['name', 'example', 'sort_order'])]
class Category extends Model
{
    /**
     * 買い物のリストだけの機能（普段の購入間隔、D-278）を見分ける名前。カテゴリーは固定（D-267）で、id は登録の順で決まり
     * 環境ごとに同じとは限らないので、名前で見分ける（画面の「いつもの」も同じ、D-270）。
     */
    public const SHOPPING = '買い物';
}
