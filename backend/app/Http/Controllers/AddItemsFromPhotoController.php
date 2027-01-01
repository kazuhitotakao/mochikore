<?php

namespace App\Http\Controllers;

use App\Http\Requests\AddItemsFromPhotoRequest;
use App\Http\Resources\BulkAddResultResource;
use App\Models\PackingList;
use App\Services\PhotoReadingRegistrationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;

class AddItemsFromPhotoController extends Controller
{
    /**
     * API-101 写真から読み取って選んだ項目を、今あるリストへ足す（F-53、SC-22-10、D-307・D-308）。
     */
    public function __invoke(AddItemsFromPhotoRequest $request, PackingList $list, PhotoReadingRegistrationService $service): JsonResponse
    {
        // 中身の操作なので所有者と共同編集のメンバーに許す。ほかの人は存在しないリストと同じ404（D-43・D-119）
        Gate::authorize('editContents', $list);

        $result = $service->addToList(
            $request->user(),
            $list,
            $request->validated('reading_id'),
            $request->validated('items'),
            $request->validated('groups'),
            $request->validated('item_ids') ?? [],
            $request->validated('item_last_checked_ats') ?? [],
            $request->validated('unhide_item_ids') ?? [],
        );

        // D-308：同じ読み取りの送り直しでは何も足さず、200で空の結果を返す。画面はリストを読み直す
        return (new BulkAddResultResource($result ?? [
            'grouping_revision' => $list->grouping_revision,
            'groups' => new Collection,
            'items' => new Collection,
            'unchecked_items' => new Collection,
            'reused_items' => [],
            'reopened_groups' => [],
            'hidden_item_ids' => [],
        ], $list))->response()->setStatusCode($result === null ? 200 : 201);
    }
}
