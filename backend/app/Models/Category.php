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
     * 「くり返し使うリスト」の初期設定がオンのカテゴリー（D-286）を見分ける名前。カテゴリーは固定（D-267）で、id は登録の順で決まり
     * 環境ごとに同じとは限らないので、名前で見分ける（画面が言葉を「買い足し候補」などにするのも同じ名前、D-287）。
     */
    public const SHOPPING = '買い物';

    /**
     * D-286：このカテゴリーのリストは、利用者が選んでいなくても「くり返し使うリスト」にするか。買い物だけオン。
     */
    public function isRecurringByDefault(): bool
    {
        return $this->name === self::SHOPPING;
    }
}
