<?php

namespace App\Http\Controllers;

use App\Http\Requests\ReorderCombinedViewsRequest;
use App\Http\Requests\ReorderListsRequest;
use App\Http\Requests\UpdateCombinedViewSortRequest;
use App\Http\Requests\UpdateListSortRequest;
use App\Services\CombinedViewService;
use App\Services\ListOrderService;
use Illuminate\Http\Response;

/**
 * 自分のリスト一覧（SC-05）の並び順。リストのカード（D-170）と、まとめ表示のカード（D-171）を別々に選ぶ。
 * 本人のものだけを変えるので、認可は不要（ログインとメール認証だけ）。
 */
class ListOrderController extends Controller
{
    /**
     * API-77 リスト一覧の並び順を変える。
     */
    public function updateSort(UpdateListSortRequest $request, ListOrderService $service): Response
    {
        $service->changeSort($request->user(), $request->listSort());

        return response()->noContent();
    }

    /**
     * API-78 リスト一覧を手動で並べた順を保存する。
     */
    public function reorder(ReorderListsRequest $request, ListOrderService $service): Response
    {
        $service->reorder($request->user(), $request->listIds());

        return response()->noContent();
    }

    /**
     * API-79 まとめ表示のカードの並び順を変える。
     */
    public function updateCombinedViewSort(UpdateCombinedViewSortRequest $request, CombinedViewService $service): Response
    {
        $service->changeSort($request->user(), $request->combinedViewSort());

        return response()->noContent();
    }

    /**
     * API-80 まとめ表示のカードを手動で並べた順を保存する。
     */
    public function reorderCombinedViews(ReorderCombinedViewsRequest $request, CombinedViewService $service): Response
    {
        $service->reorder($request->user(), $request->combinedViewIds());

        return response()->noContent();
    }
}
