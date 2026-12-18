<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * よく使うグループ1件。API-39・40 で同じ形にする。category と中の項目（items）を読み込んでから使う。
 */
class SavedGroupResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $repeatingIndexes = $this->items->values()->filter(fn ($item) => $item->is_repeating)->keys()->all();

        return [
            'id' => $this->id,
            'name' => $this->name,
            // D-122：候補から足したグループは、この設定で始まる
            'check_mode' => $this->check_mode,
            // D-172：中の項目の名前（保存した順）。よく使う項目から追加（SC-08）で件数と中身を見せる。
            // グループ整理（SC-09）で保存したもの・今までに保存したものは空
            'items' => $this->items->pluck('name')->all(),
            'repeating_item_indexes' => $this->when($repeatingIndexes !== [], $repeatingIndexes),
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
        ];
    }
}
