<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-15 公開リスト一覧の1件。D-136：公開用の写し（PublicList）を返す。
 */
class PublicListSummaryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        // D-32・63：作成者の情報・持ち物の件数・本人用の項目を公開用の応答に含めない
        return [
            // URL・通報・コピー元は、今までどおり元のリストの番号（D-136）
            'id' => $this->packing_list_id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            // D-23・D-136：最初に公開した日時。公開内容を更新しても変わらない
            'published_at' => $this->published_at,
        ];
    }
}
