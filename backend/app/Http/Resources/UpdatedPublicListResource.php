<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

class UpdatedPublicListResource extends PublicListSummaryResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            'content_updated_at' => $this->content_updated_at,
        ];
    }
}
