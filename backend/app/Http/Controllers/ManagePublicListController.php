<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Http\Requests\PublicListDisplayNameRequest;
use App\Http\Requests\PublishListRequest;
use App\Http\Requests\UpdatePublicListTagsRequest;
use App\Http\Resources\PublicListSummaryResource;
use App\Http\Resources\UpdatedPublicListResource;
use App\Models\PackingList;
use App\Models\PublicList;
use App\Services\PublicListService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class ManagePublicListController extends Controller
{
    public function store(PublishListRequest $request, PackingList $list, PublicListService $service): JsonResponse
    {
        Gate::authorize('update', $list);
        $publicList = $service->publish($request->user(), $list, $request->validated('show_display_name', false), $request->validated('tags', []));

        return (new PublicListSummaryResource($publicList->load(['category', 'user:id,display_name', 'tags'])->loadCount(['likes', 'copies'])))
            ->response()->setStatusCode($publicList->wasRecentlyCreated ? 201 : 200);
    }

    public function update(NoBodyRequest $request, PackingList $list, PublicListService $service): UpdatedPublicListResource
    {
        Gate::authorize('update', $list);

        return new UpdatedPublicListResource($service->refresh($request->user(), $list)->load(['category', 'user:id,display_name', 'tags'])->loadCount(['likes', 'copies']));
    }

    public function index(Request $request): AnonymousResourceCollection
    {
        $fields = $request->validate(
            ['page' => ['bail', 'sometimes', 'required', 'string', 'regex:/\A[1-9][0-9]*\z/', 'integer', 'max:9007199254740991']],
            ['page.*' => __('validation.public_search.page')],
        );
        // D-210：SC-21 は全部を1画面に出して絞り込むので、1人の上限（D-200）までを1回で返す
        $lists = $request->user()->publicLists()->listed()->with(['category', 'user:id,display_name', 'tags'])->withReactionCounts()
            ->orderByDesc('published_at')->orderByDesc('id')
            ->paginate(PublicList::MAX_PER_USER, ['*'], 'page', (int) ($fields['page'] ?? 1));

        return PublicListSummaryResource::collection($lists);
    }

    public function updateDisplayName(PublicListDisplayNameRequest $request, PublicList $publicList, PublicListService $service): PublicListSummaryResource
    {
        $updated = $service->updateDisplayName($request->user(), $publicList, $request->validated('show_display_name'));

        return new PublicListSummaryResource($updated->load(['category', 'user:id,display_name', 'tags'])->loadCount(['likes', 'copies']));
    }

    /**
     * API-96・D-82：公開した後に、本人がタグを置き換える（自分の公開リスト SC-21 の「タグを編集」）。
     */
    public function updateTags(UpdatePublicListTagsRequest $request, PublicList $publicList, PublicListService $service): PublicListSummaryResource
    {
        $updated = $service->updateTags($request->user(), $publicList, $request->validated('tags'));

        return new PublicListSummaryResource($updated->load(['category', 'user:id,display_name', 'tags'])->loadCount(['likes', 'copies']));
    }

    public function destroy(NoBodyRequest $request, PublicList $publicList, PublicListService $service): Response
    {
        $service->delete($request->user(), $publicList);

        return response()->noContent();
    }
}
