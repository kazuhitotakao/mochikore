<?php

namespace App\Http\Controllers;

use App\Http\Requests\ReorderListsRequest;
use App\Http\Requests\UpdateListSortRequest;
use App\Services\ListOrderService;
use Illuminate\Http\Response;

/**
 * D-170：自分のリスト一覧（SC-05）の並び順。本人のものだけを変えるので、認可は不要（ログインとメール認証だけ）。
 */
class ListOrderController extends Controller
{
    /**
     * API-77 並び順を変える。
     */
    public function updateSort(UpdateListSortRequest $request, ListOrderService $service): Response
    {
        $service->changeSort($request->user(), $request->listSort());

        return response()->noContent();
    }

    /**
     * API-78 自分で並べた順を保存する。
     */
    public function reorder(ReorderListsRequest $request, ListOrderService $service): Response
    {
        $service->reorder($request->user(), $request->listIds());

        return response()->noContent();
    }
}
