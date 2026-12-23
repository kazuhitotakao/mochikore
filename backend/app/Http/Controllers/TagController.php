<?php

namespace App\Http\Controllers;

use App\Http\Requests\SearchTagsRequest;
use App\Http\Requests\TagSuggestionsRequest;
use App\Services\TagService;
use Illuminate\Http\JsonResponse;

/**
 * D-82：「タグを選択」の画面（一般公開の確認 SC-07-4・自分の公開リスト SC-21）で使うタグ。
 */
class TagController extends Controller
{
    /**
     * API-94 おすすめ。カテゴリー関連は20件まで、共通タグはそのカテゴリー用の表を全部（人気タグを先に）。
     */
    public function suggestions(TagSuggestionsRequest $request, TagService $tags): JsonResponse
    {
        return response()->json(['data' => $tags->suggestionsForPublishing($request->categoryId())]);
    }

    /**
     * API-95 入力したときの候補。10件までと、同じタグが候補にあるか（exact_match）。
     */
    public function index(SearchTagsRequest $request, TagService $tags): JsonResponse
    {
        return response()->json(['data' => $tags->search($request->validated('keyword'))]);
    }
}
