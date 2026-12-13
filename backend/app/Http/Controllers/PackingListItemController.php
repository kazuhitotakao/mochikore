<?php

namespace App\Http\Controllers;

use App\Http\Requests\StorePackingListItemRequest;
use App\Http\Requests\UpdatePackingListItemRequest;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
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
        return (new PackingListItemResource($service->add($request->user(), $list, $request->validated('name'), $request->validated('memo'))))
            ->withMemberNames($list->loadMemberNames());
    }

    /**
     * API-11 持ち物の名前・メモ・チェックの変更。送られた項目だけを変える（C-03）。
     */
    public function update(UpdatePackingListItemRequest $request, PackingListItem $item, PackingListItemService $service): PackingListItemResource
    {
        // D-43・D-119：持ち物が入っているリストの所有者・メンバーでなければ、存在しない持ち物と同じ404
        Gate::authorize('editContents', $item->packingList);

        // D-130・D-223：チェックした人・変えた人も返し、自分が付けた・変えた直後から表示名を出せるようにする
        return (new PackingListItemResource($service->update($request->user(), $item, $request->validated())))
            ->withMemberNames($item->packingList->loadMemberNames());
    }

    /**
     * API-12 持ち物の削除。親リストの is_public を返す（D-62。D-136で、削除しても公開は変わらない）。
     * D-202：共同編集のメンバーには公開中を返さない（API-07 と同じ）
     */
    public function destroy(Request $request, PackingListItem $item, PackingListItemService $service): JsonResource
    {
        Gate::authorize('editContents', $item->packingList);
        $isPublic = $service->delete($item);

        return new JsonResource(['is_public' => $isPublic && $item->packingList->isOwnedBy($request->user())]);
    }
}
