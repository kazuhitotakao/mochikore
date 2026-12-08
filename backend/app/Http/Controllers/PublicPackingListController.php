<?php

namespace App\Http\Controllers;

use App\Http\Requests\IndexPublicListsRequest;
use App\Http\Resources\PublicListDetailResource;
use App\Http\Resources\PublicListSummaryResource;
use App\Models\PackingList;
use App\Models\PublicList;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;

/**
 * D-136：公開リスト一覧・詳細は、元のリストではなく公開用の写し（公開した時点の内容）を返す。
 */
class PublicPackingListController extends Controller
{
    /**
     * API-16 公開リストの内容。公開IDで読む（D-196）。
     */
    public function show(PublicList $publicList): PublicListDetailResource
    {
        // 更新中に、差し替えの前後で異なるグループと項目を混ぜない。
        $public = DB::transaction(fn () => PublicList::listed()->sharedLock()
            ->with([
                'category',
                'user:id,display_name',
                'groups' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
                'items' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
            ])->findOrFail($publicList->id), 3);

        return new PublicListDetailResource($public);
    }

    /**
     * API-15 公開リスト一覧。リスト名・カテゴリーは公開した時点のもので探す（D-136）。
     */
    public function index(IndexPublicListsRequest $request): AnonymousResourceCollection
    {
        $filters = $request->validated();
        $lists = PublicList::listed()->with(['category', 'user:id,display_name']);

        if (($filters['keyword'] ?? null) !== null) {
            // D-18：入力の%・_をワイルドカードにせず、リスト名の部分一致だけで探す
            $keyword = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $filters['keyword']);
            $lists->whereRaw("title LIKE ? ESCAPE '!'", ['%'.$keyword.'%']);
        }

        if (isset($filters['category_id'])) {
            $lists->where('category_id', (int) $filters['category_id']);
        }

        if (($filters['sort'] ?? PackingList::SORT_NEWEST) === PackingList::SORT_MOST_COPIED) {
            // D-117：ほかの利用者のうち、今あるコピーを持つ人の数。同じ人の何回ものコピーは1と数え、
            // 本人のコピーは数えない。数は保存せず、読むたびに数える（コピーの削除・退会でも食い違わない）
            $lists->orderByDesc(
                DB::table('packing_lists as copies')
                    ->selectRaw('count(distinct copies.user_id)')
                    ->whereColumn('copies.source_public_list_id', 'public_lists.id')
                    ->whereRaw('(public_lists.user_id IS NULL OR copies.user_id <> public_lists.user_id)')
            );
        }

        // D-23・D-136：最初に公開した日時が新しい順。同じなら番号が大きい順（D-117の同じ数のときも同じ）。
        // D-53：標準のmeta・linksを維持する
        $page = $lists->orderByDesc('published_at')->orderByDesc('id')
            ->paginate(20, ['*'], 'page', (int) ($filters['page'] ?? 1))
            ->appends(Arr::except($filters, 'page'));

        return PublicListSummaryResource::collection($page);
    }
}
