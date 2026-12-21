<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * 共同編集のメンバー（編集者、D-119）。招待リンクから参加した人を、リストごとに1行で持つ。
 * 所有者は packing_lists.user_id で持ち、この表には入れない。
 * D-260：自分で抜けた（API-60）ときは「元に戻す」ために一時削除（SoftDeletes）にし、抜けている間はメンバーとして扱わない。
 * 次の日の0時の整理で、外されたとき（API-59）と同じ後片付けをしてから完全に消す。
 */
#[Fillable(['user_id'])]
class PackingListMember extends Model
{
    use SoftDeletes;

    /**
     * @return BelongsTo<PackingList, $this>
     */
    public function packingList(): BelongsTo
    {
        return $this->belongsTo(PackingList::class);
    }

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
