<?php

namespace App\Http\Controllers;

use App\Http\Requests\UpdateListVisibilityRequest;
use App\Http\Resources\ListVisibilityResource;
use App\Models\PackingList;
use App\Services\PublicListService;
use Illuminate\Support\Facades\Gate;

class UpdateListVisibilityController extends Controller
{
    /**
     * API-14 公開・非公開の切り替え。D-136：公開するとそのときの内容を写し、非公開にすると写しを消す。
     */
    public function __invoke(UpdateListVisibilityRequest $request, PackingList $list, PublicListService $service): ListVisibilityResource
    {
        Gate::authorize('update', $list);

        return new ListVisibilityResource($service->updateVisibility($list, $request->validated('is_public')));
    }
}
