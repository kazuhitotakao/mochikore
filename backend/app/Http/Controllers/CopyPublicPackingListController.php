<?php

namespace App\Http\Controllers;

use App\Http\Requests\CopyPublicPackingListRequest;
use App\Http\Resources\PackingListResource;
use App\Models\PublicList;
use App\Services\PackingListService;

class CopyPublicPackingListController extends Controller
{
    public function __invoke(CopyPublicPackingListRequest $request, PublicList $publicList, PackingListService $service): PackingListResource
    {
        $copy = $service->copyPublic($request->user(), $publicList);

        return new PackingListResource($copy->load('category'));
    }
}
