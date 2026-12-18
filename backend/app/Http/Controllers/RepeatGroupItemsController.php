<?php

namespace App\Http\Controllers;

use App\Http\Middleware\NotifyListChange;
use App\Http\Requests\NoBodyRequest;
use App\Models\PackingListGroup;
use App\Services\PackingListItemService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class RepeatGroupItemsController extends Controller
{
    /** API-90・D-243：「全項目に繰り返しを設定」。対象はURLのグループで決まる。 */
    public function __invoke(NoBodyRequest $request, PackingListGroup $group, PackingListItemService $service): JsonResponse
    {
        Gate::authorize('editContents', $group);

        $result = $service->repeatGroupItems($request->user(), $group);
        if ($result['private'] || ! $result['changed']) {
            request()->attributes->set(NotifyListChange::PRIVATE_CHANGE, true);
        }

        return response()->json(['data' => ['item_ids' => $result['item_ids']]]);
    }
}
