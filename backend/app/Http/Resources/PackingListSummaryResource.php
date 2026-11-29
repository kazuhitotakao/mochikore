<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-05 自分のリスト一覧の1行（D-63）。category と items_count・members_count を読み込んでから使う。
 */
class PackingListSummaryResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $isOwner = $this->user_id === $request->user()->id;

        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            // 削除済み（SoftDeletes）の持ち物は数えない
            'items_count' => $this->items_count,
            'is_public' => $this->is_public,
            // D-119：参加しているリストも一覧に出すので、所有者かと、メンバーの数（所有者を除く）を返す
            'is_owner' => $isOwner,
            'member_count' => $this->members_count,
            // D-138：「招待中」の印のため、所有者のリストに有効な招待リンクがあるかだけを返す（招待リンクの文字は返さない、D-119）
            'is_inviting' => $isOwner && $this->hasValidInvite(),
            'updated_at' => $this->updated_at,
        ];
    }
}
