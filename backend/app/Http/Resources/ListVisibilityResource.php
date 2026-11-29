<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-14・73 の応答。publicList を読み込んだリストを渡す。
 */
class ListVisibilityResource extends JsonResource
{
    /**
     * @return array{is_public: bool, public_updated_at: mixed}
     */
    public function toArray(Request $request): array
    {
        return [
            'is_public' => $this->is_public,
            // D-136：公開内容を保存した日時（「11/29の内容」）。非公開なら null
            'public_updated_at' => $this->publicList?->content_updated_at,
        ];
    }
}
