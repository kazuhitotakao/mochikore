<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

class RepeatGroupItemsController extends Controller
{
    /**
     * API-90・D-243：旧画面の「全項目に繰り返しを設定」。D-264 で繰り返し利用の設定をやめたので、開いたままの旧画面が
     * 送ってもエラーにせず、何も変えずにグループの中の項目のIDだけを返す。
     */
    public function __invoke(NoBodyRequest $request, PackingListGroup $group): JsonResponse
    {
        // D-43・D-119：グループが入っているリストの所有者・メンバーでなければ、存在しないグループと同じ404
        Gate::authorize('editContents', $group);

        $itemIds = PackingListItem::where('group_id', $group->id)->orderBy('sort_order')->orderBy('id')->pluck('id')->all();

        return response()->json(['data' => ['item_ids' => $itemIds]]);
    }
}
