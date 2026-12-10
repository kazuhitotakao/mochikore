<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * D-203：公開内容をコピーした人の記録。1つの公開内容に1人1行で、数だけを返す（誰かは返さない）。
 * 退会した人の行は user_id を NULL にして残す。
 */
class PublicListCopy extends Model
{
    public const UPDATED_AT = null;
}
