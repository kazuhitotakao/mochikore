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
     * API-44 グループの名前・非表示の変更（D-109・D-250）。SC-07 の見出しから呼ぶ。送られた項目だけを変える（C-03）。
     * check_mode は旧画面との互換用（D-248）。
     * D-282：「自分だけ」のグループはやめた。開いたままの旧画面が送る is_private は、false なら受け取って使わない（true は入力エラー）。
     */
    public function __invoke(UpdateGroupRequest $request, PackingListGroup $group, GroupingService $service): PackingListGroupResource
    {
        // D-43：グループが入っているリストの所有者・メンバーでなければ、存在しないグループと同じ404（D-119）
        Gate::authorize('editContents', $group);

        return new PackingListGroupResource($service->update($group, $request->safe()->except('is_private')));
    }
}
