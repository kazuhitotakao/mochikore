<?php

namespace App\Http\Resources;

use App\Models\PackingListItemCheck;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * D-249：チェックの履歴の1回分（API-91）。付けた人は、共同編集のリストの今の所有者・メンバーだけ表示名を返し
 * （PackingListItemResource::memberNames と同じ決まり、D-130）、利用者のIDは返さない（D-119）。
 *
 * @mixin PackingListItemCheck
 */
class PackingListItemCheckResource extends JsonResource
{
    /**
     * @param  Collection<int, string>  $memberNames
     */
    public function __construct(PackingListItemCheck $resource, private Collection $memberNames)
    {
        parent::__construct($resource);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'checked_at' => $this->checked_at,
            'checked_by' => $this->checked_by !== null && $this->memberNames->has($this->checked_by)
                ? ['display_name' => $this->memberNames->get($this->checked_by)]
                : null,
        ];
    }
}
