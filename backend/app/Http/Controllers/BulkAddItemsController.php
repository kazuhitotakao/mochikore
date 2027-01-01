<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreBulkItemsRequest;
use App\Http\Resources\BulkAddResultResource;
use App\Models\PackingList;
use App\Services\PackingListItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class BulkAddItemsController extends Controller
{
    /**
     * API-34 よく使う項目・よく使うグループから一括追加（F-22・F-28、D-172）。
     * D-270：「いつもの」で選んだこのリストの持ち物は、チェックを外して戻す（F-49）。
     * D-280：画面が見た後に買われていた持ち物は戻さず、チェック済みのまま返す。
     * D-285：画面が隠した項目と見ていた持ち物（unhide_item_ids）は、再表示して戻す。
     * D-293：隠したグループの中の持ち物なら、グループを再表示し、残りの持ち物は個別に隠す。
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

        return (new BulkAddResultResource($result, $list))->response()->setStatusCode(201);
    }
}
