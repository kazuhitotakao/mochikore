<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-18。選択画面で名前の下に例を添える（D-33）。
 * D-286：「くり返し使うリスト」の初期設定も返し、画面がカテゴリーを選んだときのスイッチの向きを決められるようにする。
 */
class CategoryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'example' => $this->example,
            'is_recurring_default' => $this->isRecurringByDefault(),
        ];
    }
}
