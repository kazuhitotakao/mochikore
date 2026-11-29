<?php

namespace App\Http\Controllers;

use App\Http\Requests\RefreshPublicContentRequest;
use App\Http\Resources\ListVisibilityResource;
use App\Models\PackingList;
use App\Services\PublicListService;
use Illuminate\Support\Facades\Gate;

class RefreshPublicContentController extends Controller
{
    /**
     * API-73 公開内容を、今のリストの内容で置き換える（D-136）。送る項目はない。所有者だけができる（D-119）。
     */
    public function __invoke(RefreshPublicContentRequest $request, PackingList $list, PublicListService $service): ListVisibilityResource
    {
        Gate::authorize('update', $list);

        return new ListVisibilityResource($service->refresh($list));
    }
}
