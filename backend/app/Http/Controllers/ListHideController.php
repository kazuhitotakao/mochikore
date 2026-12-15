<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Models\PackingList;
use App\Models\PackingListHide;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

/**
 * API-88・89・D-238：自分のリスト一覧（SC-05）で、リストを一覧から非表示にする・一覧に戻す。
 * 所有者と共同編集のメンバーが、自分の一覧でだけ使える（ほかのメンバーの一覧・閲覧・編集は変えない）。
 * 本人だけのものなので、リストの更新日時（D-24）は変えず、配信（F-35）もしない。ピン留め・手動の位置は残す。
 */
class ListHideController extends Controller
{
    /**
     * API-88 一覧から非表示にする。送り直しても1行のまま。
     */
    public function store(NoBodyRequest $request, PackingList $list): Response
    {
        Gate::authorize('view', $list);

        $now = now();
        PackingListHide::insertOrIgnore([
            'user_id' => $request->user()->id,
            'packing_list_id' => $list->id,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return response()->noContent();
    }

    /**
     * API-89 一覧に戻す。非表示にしていなくても成功にする（送り直しで失敗させない）。
     */
    public function destroy(NoBodyRequest $request, PackingList $list): Response
    {
        Gate::authorize('view', $list);

        PackingListHide::where('user_id', $request->user()->id)
            ->where('packing_list_id', $list->id)
            ->delete();

        return response()->noContent();
    }
}
