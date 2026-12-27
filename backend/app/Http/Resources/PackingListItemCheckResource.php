<?php

namespace App\Http\Resources;

use App\Models\PackingListItemCheck;
use App\Services\CheckHistoryService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * D-249：チェックの履歴の1回分（API-91）。付けた人は、共同編集のリストの今の所有者・メンバーだけ表示名と色の番号を返し
 * （PackingListItemResource::memberNames と同じ決まり、D-130・D-266）、利用者のIDは返さない（D-119）。
 * D-283：1件ずつ消すための行の番号（最後のチェックから補った行のない履歴は null）と、見ている人が消せるかも返す。
 *
 * @mixin PackingListItemCheck
 */
class PackingListItemCheckResource extends JsonResource
{
    /**
     * @param  Collection<int, array{display_name: string, color: int}>  $memberNames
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
            'id' => $this->resource->getKey(),
            'checked_at' => $this->checked_at,
            'checked_by' => PackingListItemResource::nameOf($this->checked_by, $this->memberNames),
            // 名前を返す人（今の所有者・メンバー）のうち、ほかの人の履歴だけは消せない
            'can_delete' => CheckHistoryService::canDelete($this->resource, $request->user(), $this->memberNames->keys()),
        ];
    }
}
