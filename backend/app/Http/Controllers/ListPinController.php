<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Models\PackingList;
use App\Models\PackingListPin;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

/**
 * API-86・87・D-218：自分のリスト一覧（SC-05）で、リストをピン留めする・外す。
 * 所有者と共同編集のメンバーが、自分の一覧にだけピン留めできる（ほかのメンバーの一覧は変えない）。
 * 本人だけのものなので、リストの更新日時（D-24）は変えず、配信（F-35）もしない。
 */
class ListPinController extends Controller
{
    /**
     * API-86 ピン留めする。送り直しても1行のまま。
     */
    public function store(NoBodyRequest $request, PackingList $list): Response
    {
        Gate::authorize('view', $list);

        $now = now();
        PackingListPin::insertOrIgnore([
            'user_id' => $request->user()->id,
            'packing_list_id' => $list->id,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return response()->noContent();
    }

    /**
     * API-87 ピン留めを外す。ピン留めしていなくても成功にする（送り直しで失敗させない）。
     */
    public function destroy(NoBodyRequest $request, PackingList $list): Response
    {
        Gate::authorize('view', $list);

        PackingListPin::where('user_id', $request->user()->id)
            ->where('packing_list_id', $list->id)
            ->delete();

        return response()->noContent();
    }
}
