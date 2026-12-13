<?php

namespace App\Http\Controllers;

use App\Http\Requests\PasteItemsRequest;
use App\Http\Resources\PackingListGroupResource;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class PasteItemsController extends Controller
{
    /**
     * API-74 貼り付けた文から、グループと項目をまとめて追加する（F-40、D-161）。
     * 作ったグループと、足した項目と、増えた grouping_revision を返す。
     */
    public function __invoke(PasteItemsRequest $request, PackingList $list, PackingListItemService $service): JsonResponse
    {
        // 中身の操作なので所有者と共同編集のメンバーに許す。ほかの人は存在しないリストと同じ404（D-43・D-119）
        Gate::authorize('editContents', $list);

        $result = $service->addPasted(
            $request->user(),
            $list,
            $request->validated('items'),
            $request->validated('groups'),
        );

        // D-130・D-223：チェック済みで足した項目のチェックした人と、足した人も返し、足した直後から表示名を出せるようにする
        $list->loadMemberNames();

        return response()->json([
            'data' => [
                'grouping_revision' => $result['grouping_revision'],
                'groups' => PackingListGroupResource::collection($result['groups'])->resolve($request),
                'items' => PackingListItemResource::collection(
                    $result['items']->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($list)),
                )->resolve($request),
            ],
        ], 201);
    }
}
