<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * グループ1件。API-44・75 などの応答で、画面はこの値で見出しを更新する（D-109・D-166）。
 * 項目は API-29 の groups と同じ。
 */
class PackingListGroupResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'sort_order' => $this->sort_order,
            'check_mode' => $this->check_mode,
            // D-236：本人の「自分だけ」のグループか
            'is_private' => $this->isPrivate(),
            // D-250：非表示にしたグループか
            'is_hidden' => (bool) $this->is_hidden,
        ];
    }
}
