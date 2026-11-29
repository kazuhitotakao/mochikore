<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-48 限定公開のリンクのリスト（D-114）。元のリストの今の内容を返す。公開リスト（API-15・16）は PublicList の応答を使う（D-136）。
 */
class PublicPackingListSummaryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        // D-32・63：作成者の情報・持ち物の件数・本人用の項目を公開用の応答に含めない
        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            'created_at' => $this->created_at,
        ];
    }
}
