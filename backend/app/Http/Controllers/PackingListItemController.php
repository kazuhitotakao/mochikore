<?php

namespace App\Http\Controllers;

use App\Http\Middleware\NotifyListChange;
use App\Http\Requests\StorePackingListItemRequest;
use App\Http\Requests\UpdatePackingListItemRequest;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
use App\Services\PurchaseIntervalService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Gate;

class PackingListItemController extends Controller
{
    /**
     * API-10 持ち物の追加。メモ（D-141）は任意で、省略したらメモなし。
     */
    public function store(StorePackingListItemRequest $request, PackingList $list, PackingListItemService $service): PackingListItemResource
    {
        Gate::authorize('editContents', $list);

        // 新しく作ったデータを返すと、Laravelが201にする。D-223：足した人も返し、足した直後から表示名を出せるようにする
        $item = $service->add(
            $request->user(), $list, $request->validated('name'), $request->validated('memo'), $request->validated('insert_after'),
        );
        // D-236：本人だけに見える追加は、共有リストが変わったという合図も出さない。
        if ($item->isPrivate()) {
            request()->attributes->set(NotifyListChange::PRIVATE_CHANGE, true);
        }

        return (new PackingListItemResource($item))
            ->withMemberNames($list->loadMemberNames());
    }

    /**
     * API-11 項目の名前・メモ・チェック・非表示（D-250）の変更。送られた項目だけを変える（C-03）。
     * D-264：繰り返し利用の設定はやめた。開いたままの旧画面が送る is_repeating は、エラーにせず受け取って使わない。
     */
    public function update(UpdatePackingListItemRequest $request, PackingListItem $item, PackingListItemService $service, PurchaseIntervalService $purchaseIntervals): PackingListItemResource
    {
        // D-43・D-119：持ち物が入っているリストの所有者・メンバーでなければ、存在しない持ち物と同じ404
        Gate::authorize('editContents', $item);

        $item = $service->update($request->user(), $item, $request->safe()->except('is_repeating'));
        // D-236：自分だけの項目を切り替えても、共有リストが変わったという合図を出さない。
        if ($item->isPrivate()) {
            request()->attributes->set(NotifyListChange::PRIVATE_CHANGE, true);
        }

        // D-130・D-223：チェックした人・変えた人も返し、自分が付けた・変えた直後から表示名を出せるようにする
        return (new PackingListItemResource($item))
            ->withMemberNames($item->packingList->loadMemberNames())
            ->withPurchaseIntervals($purchaseIntervals->forItems($item->packingList, [$item]));
    }

    /**
     * API-12 持ち物の削除。親リストの is_public を返す（D-62。D-136で、削除しても公開は変わらない）。
     * D-202：共同編集のメンバーには公開中を返さない（API-07 と同じ）
     */
    public function destroy(Request $request, PackingListItem $item, PackingListItemService $service): JsonResource
    {
        Gate::authorize('editContents', $item);
        $isPublic = $service->delete($request->user(), $item);

        return new JsonResource(['is_public' => $isPublic && $item->packingList->isOwnedBy($request->user())]);
    }
}
