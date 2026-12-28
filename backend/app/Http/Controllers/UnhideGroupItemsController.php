<?php

namespace App\Http\Controllers;

use App\Http\Requests\UnhideGroupItemsRequest;
use App\Models\PackingListGroup;
use App\Services\PackingListItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class UnhideGroupItemsController extends Controller
{
    /**
     * API-98 グループの中の隠した項目をまとめて再表示する（F-47、D-294）。隠した一覧の「すべて再表示」から呼ぶ。
     * 送った項目のうち、今このグループに見えている項目のIDを返す。
     */
    public function __invoke(UnhideGroupItemsRequest $request, PackingListGroup $group, PackingListItemService $service): JsonResponse
    {
        // D-43・D-119：グループが入っているリストの所有者・メンバーでなければ、存在しないグループと同じ404
        Gate::authorize('editContents', $group);

        return response()->json(['data' => [
            'item_ids' => $service->unhideInGroup($request->user(), $group, $request->validated('item_ids')),
        ]]);
    }
}
