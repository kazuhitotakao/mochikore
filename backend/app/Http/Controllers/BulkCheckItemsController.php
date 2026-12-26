<?php

namespace App\Http\Controllers;

use App\Http\Requests\BulkCheckItemsRequest;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
use App\Services\PurchaseIntervalService;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Gate;

class BulkCheckItemsController extends Controller
{
    /**
     * API-37 選んだ持ち物をまとめてチェック・解除する（F-25、D-99）。SC-07 のグループの見出しのチェックで使う。
     * 変えた後の持ち物（チェックと前回の日付）を返す（D-122）。
     */
    public function __invoke(BulkCheckItemsRequest $request, PackingList $list, PackingListItemService $service, PurchaseIntervalService $purchaseIntervals): AnonymousResourceCollection
    {
        Gate::authorize('editContents', $list);

        $items = $service->setChecks($request->user(), $list, $request->validated('item_ids'), $request->validated('is_checked'));
        // D-130：チェックした人も返す（今回付けた持ち物は自分、付いていた持ち物は前の人のまま）
        $list->loadMemberNames();
        $intervals = $purchaseIntervals->forItems($list, $items);

        return PackingListItemResource::collection(
            $items->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($list)->withPurchaseIntervals($intervals)),
        );
    }
}
