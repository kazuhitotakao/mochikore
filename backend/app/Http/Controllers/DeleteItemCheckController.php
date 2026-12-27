<?php

namespace App\Http\Controllers;

use App\Http\Middleware\NotifyListChange;
use App\Http\Requests\DeleteItemCheckRequest;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
use App\Services\PurchaseIntervalService;
use Illuminate\Support\Facades\Gate;

class DeleteItemCheckController extends Controller
{
    /**
     * API-97 チェックの履歴を1件消す（D-283）。SC-07・SC-20 の「チェックの履歴」の行の「…」から呼ぶ。
     * 消した後の項目（チェック・前回の日時・普段の購入間隔）を返し、画面は読み直さずに反映する。
     */
    public function __invoke(DeleteItemCheckRequest $request, PackingListItem $item, string $check, PackingListItemService $service, PurchaseIntervalService $purchaseIntervals): PackingListItemResource
    {
        // D-43・D-119：項目が入っているリストの所有者・メンバーでなければ、存在しない項目と同じ404
        Gate::authorize('editContents', $item);

        $item = $service->deleteCheck($request->user(), $item, (int) $check, $request->validated('uncheck'));
        // D-236：自分だけの項目の履歴を消しても、共有リストが変わったという合図を出さない
        if ($item->isPrivate()) {
            request()->attributes->set(NotifyListChange::PRIVATE_CHANGE, true);
        }

        return (new PackingListItemResource($item))
            ->withMemberNames($item->packingList->loadMemberNames())
            ->withPurchaseIntervals($purchaseIntervals->forItems($item->packingList, [$item]));
    }
}
