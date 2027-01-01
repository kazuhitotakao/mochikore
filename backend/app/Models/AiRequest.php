<?php

namespace App\Models;

use App\Enums\AiRequestStatus;
use Database\Factories\AiRequestFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * 写真の読み取り（F-53）1回分の記録。番号（id）を reading_id として画面へ返し、登録（API-100・101）で1回だけ受け取る（D-308）。
 * 使った人・回数・費用・登録したリストだけを持ち、写真と読み取った文字は、この表にもログにも残さない（D-310）。
 */
#[Fillable(['feature', 'status', 'provider', 'model', 'input_tokens', 'output_tokens', 'is_counted', 'estimated_cost_yen', 'cost_yen'])]
class AiRequest extends Model
{
    /** @use HasFactory<AiRequestFactory> */
    use HasFactory;

    // 機能の名前（feature）。今は写真の読み取りだけ
    public const FEATURE_LIST_PHOTO = 'list_photo';

    // V-50：受け取る写真の中身（2.5MB）と、長い辺の大きさ
    public const MAX_PHOTO_BYTES = 2_621_440;

    public const MAX_PHOTO_SIDE = 2000;

    // D-309：読み取り中とみなす長さ。途中で止まった読み取りが processing のまま残っても、これを過ぎたら次を受け付ける
    public const PROCESSING_SECONDS = 60;

    // D-309：利用の記録を残す月数。過ぎた行は、毎日の整理（maintenance:cleanup）で消す
    public const RETENTION_MONTHS = 13;

    // D-308・V-51：1回の登録で新しく足せる項目の数。読み取った項目と、手で足した項目を合わせて数える。API-99 が返すのもこの数まで
    public const MAX_ITEMS = 200;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'status' => AiRequestStatus::class,
            'is_counted' => 'boolean',
            // D-308：登録したリストと日時。Fillable には入れず、登録の処理（PhotoReadingRegistrationService）だけが変える
            'registered_at' => 'datetime',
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
     * 登録したリスト。一時削除したリスト（D-260）は含まない。
     *
     * @return BelongsTo<PackingList, $this>
     */
    public function packingList(): BelongsTo
    {
        return $this->belongsTo(PackingList::class);
    }
}
