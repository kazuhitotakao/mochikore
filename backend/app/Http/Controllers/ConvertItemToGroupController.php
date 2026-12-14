<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Http\Resources\PackingListGroupResource;
use App\Models\PackingListItem;
use App\Services\GroupingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class ConvertItemToGroupController extends Controller
{
    /**
     * API-75 項目をグループにする（F-24、D-166）。SC-07 の項目の「…」の「グループにする」から呼ぶ。
     * URL の項目の名前で空のグループを作り、項目は見出しに変わる。
     */
    public function __invoke(NoBodyRequest $request, PackingListItem $item, GroupingService $service): JsonResponse
    {
        // D-43：項目が入っているリストの所有者・メンバーでなければ、存在しない項目と同じ404（D-119）
        Gate::authorize('editContents', $item);

        $group = $service->convertItemToGroup($request->user(), $item);

        return response()->json([
            'data' => [
                'group' => (new PackingListGroupResource($group))->resolve($request),
            ],
        ], 201);
    }
}
