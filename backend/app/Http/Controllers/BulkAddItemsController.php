<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreBulkItemsRequest;
use App\Http\Resources\PackingListGroupResource;
use App\Http\Resources\PackingListItemResource;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Services\PackingListItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class BulkAddItemsController extends Controller
{
    /**
     * API-34 よく使う項目・よく使うグループから一括追加（F-22・F-28、D-172）。
     * D-270：「いつもの買い物」で選んだこのリストの持ち物は、チェックを外して戻す（F-49）。
     * 新しく作ったグループと、追加した持ち物と、戻した持ち物と、grouping_revision を返す。
     */
    public function __invoke(StoreBulkItemsRequest $request, PackingList $list, PackingListItemService $service): JsonResponse
    {
        // 追加先のリストの所有者・メンバーでなければ、存在しないリストと同じ404（V-12・D-119）
        Gate::authorize('editContents', $list);

        $result = $service->addFromSaved(
            $list,
            $request->user(),
            $request->validated('saved_item_ids'),
            $request->validated('saved_group_ids') ?? [],
            $request->validated('item_ids') ?? [],
            $request->validated('base_revision'),
        );

        // D-223：足した人も返し、足した直後から表示名を出せるようにする
        $list->loadMemberNames();

        return response()->json([
            'data' => [
                'grouping_revision' => $result['grouping_revision'],
                // D-172：作ったグループだけ。同じ名前の今あるグループに足したときは入らない（API-74 と同じ）
                'groups' => PackingListGroupResource::collection($result['groups'])->resolve($request),
                'items' => PackingListItemResource::collection(
                    $result['items']->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($list)),
                )->resolve($request),
                // D-270：チェックを外して戻した持ち物（送った ID のすべて。表示順）。戻さなければ []
                'unchecked_items' => PackingListItemResource::collection(
                    $result['unchecked_items']->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($list)),
                )->resolve($request),
            ],
        ], 201);
    }
}
