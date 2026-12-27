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
     * D-270：「いつもの」で選んだこのリストの持ち物は、チェックを外して戻す（F-49）。
     * D-280：画面が見た後に買われていた持ち物は戻さず、チェック済みのまま返す。
     * D-285：画面が非表示と見ていた持ち物（unhide_item_ids）は、非表示も解除して戻す。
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
            $request->validated('item_last_checked_ats') ?? [],
            $request->validated('unhide_item_ids') ?? [],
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
                // D-270：戻す持ち物として送った ID のすべて（表示順）。送らなければ []。
                // D-280：見た後に買われていて戻さなかった持ち物は、チェック済みのまま入る（画面が新しい記録に替える）
                'unchecked_items' => PackingListItemResource::collection(
                    $result['unchecked_items']->map(fn (PackingListItem $item) => (new PackingListItemResource($item))->withMemberNames($list)),
                )->resolve($request),
                // D-285：この通信で実際に戻した持ち物と、戻す前の状態。画面の「元に戻す」は、この状態へ戻す
                // （画面が見ていた状態は古いかもしれないので、Laravel が見た状態を返す）
                'reused_items' => $result['reused_items'],
            ],
        ], 201);
    }
}
