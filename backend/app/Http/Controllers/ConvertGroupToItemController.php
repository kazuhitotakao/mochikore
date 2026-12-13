<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingListGroup;
use App\Services\GroupingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class ConvertGroupToItemController extends Controller
{
    /**
     * API-76 グループを項目にする（F-24、D-166）。SC-07 の見出しの「…」の「項目にする」から呼ぶ。
     * 見出しを項目にしてグループに入っていない項目の最後に置き、中の項目をその後ろへ移す。グループは消える。
     */
    public function __invoke(NoBodyRequest $request, PackingListGroup $group, GroupingService $service): JsonResponse
    {
        // D-43：グループが入っているリストの所有者・メンバーでなければ、存在しないグループと同じ404（D-119）
        Gate::authorize('editContents', $group->packingList);

        $result = $service->convertGroupToItem($request->user(), $group);

        return response()->json([
            'data' => [
                // D-223：項目にした人も返し、項目にした直後から表示名を出せるようにする（中の項目は変えないので返さない）
                'item' => (new PackingListItemResource($result['item']))
                    ->withMemberNames($group->packingList->loadMemberNames())
                    ->resolve($request),
                'items' => PackingListItemResource::collection($result['items'])->resolve($request),
            ],
        ], 201);
    }
}
