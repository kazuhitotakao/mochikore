<?php

namespace App\Http\Controllers;

use App\Http\Resources\PackingListItemCheckResource;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Services\CheckHistoryService;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;

class ItemCheckHistoryController extends Controller
{
    /**
     * API-91 項目のチェックの履歴（D-249・D-264）。新しい順に10件まで返す。SC-07・SC-20 の「チェックの履歴」で読む。
     */
    public function __invoke(PackingListItem $item, CheckHistoryService $service): AnonymousResourceCollection
    {
        // D-43・D-119：所有者と共同編集のメンバーだけ。ほかの人には、存在しない項目と同じ404
        Gate::authorize('view', $item);

        $names = PackingListItemResource::memberNames($item->packingList->loadMemberNames());

        return PackingListItemCheckResource::collection(
            $service->historyOf($item)->map(fn (PackingListItemCheck $check) => new PackingListItemCheckResource($check, $names)),
        );
    }
}
