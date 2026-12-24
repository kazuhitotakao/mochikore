<?php

namespace App\Http\Controllers;

use App\Http\Requests\IndexPublicListsRequest;
use App\Http\Resources\PublicListDetailResource;
use App\Http\Resources\PublicListSummaryResource;
use App\Models\PackingList;
use App\Models\PublicList;
use App\Models\Tag;
use App\Services\PublicListService;
use App\Services\TagService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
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
    public function show(Request $request, PublicList $publicList): PublicListDetailResource
    {
        // D-203：ログインしているときだけ、本人がいいねしているかを読む（期限切れのトークンはログインなしと同じ、D-80）
        $viewer = $request->user('sanctum');
        // 更新中に、差し替えの前後で異なるグループと項目を混ぜない。
        $public = DB::transaction(fn () => PublicList::listed()->sharedLock()
            ->with([
                'category',
                'user:id,display_name',
                'tags',
                'groups' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
                'items' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
            ])
            ->withReactionCounts()
            // 退会した人のいいね（user_id が NULL）を、ログインしていない人のものと取り違えない
            ->withExists(['likes as is_liked' => fn ($query) => $viewer === null
                ? $query->whereRaw('1 = 0')
                : $query->where('user_id', $viewer->id)])
            ->findOrFail($publicList->id), 3);

        return new PublicListDetailResource($public);
    }

    /**
     * API-15 公開リスト一覧。リスト名・カテゴリーは公開した時点のもので探す（D-136）。
     */
    public function index(IndexPublicListsRequest $request, PublicListService $service, TagService $tags): AnonymousResourceCollection
    {
        $filters = $request->validated();
        $lists = PublicList::listed()->with(['category', 'user:id,display_name', 'tags'])->withReactionCounts();

        if (($filters['keyword'] ?? null) !== null) {
            // D-18：入力の%・_をワイルドカードにせず、部分一致で探す。D-82：リスト名かタグ名に含まれるもの。
            // タグ名もリスト名と同じ照合順序で比べる（全角半角・大小などの扱いをそろえる）
            $keyword = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $filters['keyword']).'%';
            $lists->where(fn (Builder $query) => $query->whereRaw("title LIKE ? ESCAPE '!'", [$keyword])
                ->orWhereHas('tags', fn (Builder $tag) => $tag->whereRaw("tags.name LIKE ? ESCAPE '!'", [$keyword])));
        }

        if (($filters['tag'] ?? null) !== null) {
            // D-82：タグを押して絞り込む。同じタグかは、付けるときと同じ判定の文字で比べる
            $lists->whereHas('tags', fn (Builder $tag) => $tag->where('tags.normalized_name', Tag::normalize($filters['tag'])));
        }

        if (isset($filters['category_id'])) {
            $lists->where('category_id', (int) $filters['category_id']);
        }

        // D-208：選んでいなければ、コピーの集まり具合で Laravel が決める
        $sort = $filters['sort'] ?? $service->defaultSort();
        if ($sort === PackingList::SORT_MOST_COPIED) {
            // D-117・D-203：ほかの利用者のうち、一度でもコピーした人の数（画面に出す数と同じ）。同じ人の何回ものコピーは1と数え、
            // 本人のコピーは数えない。コピーを消しても減らない
            $lists->orderByDesc('copies_count');
        }

        // D-23・D-136：最初に公開した日時が新しい順。同じなら番号が大きい順（D-117の同じ数のときも同じ）。
        // D-53：標準のmeta・linksを維持する。D-208：次のページへ移る間に選んでいないときの並びが変わっても、
        // 同じリストが2回出たり抜けたりしないよう、使った並び順をページ移動のURLに付ける
        $page = $lists->orderByDesc('published_at')->orderByDesc('id')
            ->paginate(20, ['*'], 'page', (int) ($filters['page'] ?? 1))
            ->appends([...Arr::except($filters, 'page'), 'sort' => $sort]);

        // D-208：使った並び順を返し、画面はそれを選んだ形で出す。D-207：件数を出すかは Laravel が決め、出さないときは null を返す。
        // D-82：おすすめのタグは、選んでいるカテゴリーで数える（キーワード・タグの条件とは合わせない）
        $categoryId = isset($filters['category_id']) ? (int) $filters['category_id'] : null;

        return PublicListSummaryResource::collection($page)
            ->additional(['meta' => [
                'sort' => $sort,
                'category_counts' => $service->categoryCounts(),
                'suggested_tags' => $tags->suggestionsForSearch($categoryId),
            ]]);
    }
}
