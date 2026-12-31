<?php

namespace App\Http\Controllers;

use App\Http\Requests\StorePackingListWithItemsRequest;
use App\Http\Resources\PackingListResource;
use App\Services\PhotoReadingRegistrationService;

class CreateListWithItemsController extends Controller
{
    /**
     * API-100 写真から読み取って選んだ項目で、新しいリストを作る（F-53、SC-22-10、D-308）。
     */
    public function __invoke(StorePackingListWithItemsRequest $request, PhotoReadingRegistrationService $service): PackingListResource
    {
        $list = $service->createList(
            $request->user(),
            $request->validated('reading_id'),
            $request->safe()->except(['reading_id', 'items', 'groups']),
            $request->validated('items'),
            $request->validated('groups'),
        );

        // 新しく作ったときは201、同じ読み取りの送り直しで最初のリストを返すときは200を、Laravel が付ける
        return new PackingListResource($list->load('category'));
    }
}
