<?php

namespace App\Http\Controllers;

use App\Http\Requests\UpdateGroupRequest;
use App\Http\Resources\PackingListGroupResource;
use App\Models\PackingListGroup;
use App\Services\GroupingService;
use Illuminate\Support\Facades\Gate;

class UpdateGroupController extends Controller
{
    /**
     * API-44 グループの名前・共有・非表示の変更（D-109・D-236・D-250）。SC-07 の見出しから呼ぶ。送られた項目だけを変える（C-03）。
     * check_mode は旧画面との互換用（D-248）。
     */
    public function __invoke(UpdateGroupRequest $request, PackingListGroup $group, GroupingService $service): PackingListGroupResource
    {
        // D-43：グループが入っているリストの所有者・メンバーでなければ、存在しないグループと同じ404（D-119）
        Gate::authorize('editContents', $group);

        return new PackingListGroupResource($service->update($request->user(), $group, $request->validated()));
    }
}
