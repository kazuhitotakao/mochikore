<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Http\Requests\StorePackingListRequest;
use App\Http\Requests\UpdatePackingListRequest;
use App\Http\Resources\PackingListDetailResource;
use App\Http\Resources\PackingListResource;
use App\Http\Resources\PackingListSummaryResource;
use App\Models\PackingList;
use App\Services\PackingListService;
use App\Services\PrivateGroupService;
use App\Services\PurchaseIntervalService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class PackingListController extends Controller
{
    /**
     * API-05 自分のリスト一覧。自分のリスト100件と参加しているリスト100件までなので、ページ分割しない（D-63・D-119）。
     * 並び順は本人が選んだもの（D-170）。
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $user = $request->user();
        // D-170：本人が選んだ並び順（初めは D-24 の更新が新しい順）
        $sort = $user->list_sort;

        // D-119：所有するリストと、共同編集のメンバーとして参加しているリストを一緒に並べる
        $lists = PackingList::accessibleBy($user)
            ->with('category')
            ->withCount([
                // D-236：ほかのメンバーの「自分だけ」のグループの項目は数えない
                'items' => fn ($query) => $query->visibleTo($user),
                // D-187：カードに未チェックの数を出す。1件ずつ数えないよう、一覧と一緒に数える
                // D-250：非表示の項目・非表示のグループの項目は、見えている未チェックに数えない
                'items as unchecked_items_count' => fn ($query) => $query->visibleTo($user)->shown()->where('is_checked', false),
                'members',
            ])
            // D-136：公開中かは公開用の写しがあるかで決める。1件ずつ数えないよう、まとめて読む
            ->with('publicList:id,packing_list_id')
            ->withExists('publicList as is_public')
            ->inIndexOrder($user, $sort)
            ->get();

        // D-204：一覧の下の「自分の公開リスト」のカードに、公開の有無と、いいね・コピーした人の合計を出す。
        // 本人の公開リストは100件まで（D-200）なので、まとめて読んで足す
        $published = $user->publicLists()->listed()->withReactionCounts()->get(['public_lists.id']);

        // D-170：画面が並び順の切り替えに今の並び順を出せるよう、一緒に返す
        return PackingListSummaryResource::collection($lists)
            ->additional(['meta' => [
                'list_sort' => $sort->value,
                'public_lists_summary' => [
                    'lists_count' => $published->count(),
                    'likes_count' => (int) $published->sum('likes_count'),
                    'copies_count' => (int) $published->sum('copies_count'),
                ],
            ]]);
    }

    /**
     * API-06 リストの作成。
     */
    public function store(StorePackingListRequest $request, PackingListService $service): PackingListResource
    {
        $list = $service->create($request->user(), $request->validated());

        // 新しく作ったデータを返すと、Laravelが201にする
        return new PackingListResource($list->load('category'));
    }

    /**
     * API-07 自分のリスト・参加しているリストの内容。削除済みの持ち物は返さない。
     */
    public function show(Request $request, PackingList $list, PrivateGroupService $privateGroups, PurchaseIntervalService $purchaseIntervals): PackingListDetailResource
    {
        Gate::authorize('view', $list);
        $user = $request->user();

        // 06_API一覧「グループ整理のAPI仕様」：どちらも sort_order ASC、id ASC。
        // D-236：ほかのメンバーの「自分だけ」のグループと中の項目は返さない
        $list->load([
            'category',
            'groups' => fn ($query) => $query->visibleTo($user)->orderBy('sort_order')->orderBy('id'),
            'items' => fn ($query) => $query->visibleTo($user)->orderBy('sort_order')->orderBy('id'),
            // D-136：公開中か・公開内容の日付
            'publicList',
        ])->loadMemberNames();
        // D-236：返す版は、みんなの版と本人の版を足した値（保存はしない）
        $list->grouping_revision = $privateGroups->revisionFor($list, $user);

        return new PackingListDetailResource($list, $purchaseIntervals->forItems($list, $list->items));
    }

    /**
     * API-08 リストの編集。送られた項目だけを変える（C-03）。
     */
    public function update(UpdatePackingListRequest $request, PackingList $list): PackingListResource
    {
        Gate::authorize('update', $list);

        // D-24：内容が変わったときだけ updated_at が新しくなり、一覧の上に戻る
        $list->update($request->validated());

        return new PackingListResource($list->load('category'));
    }

    /**
     * API-09 リストの削除。D-260（利用者が選んだ）：「元に戻す」（API-92）のために一時削除にし、次の日の0時の整理で完全に消す。
     * そのとき、持ち物（削除済みを含む）・グループ・メンバー・通報はDBが一緒に消す（04_テーブル定義）。
     */
    public function destroy(PackingList $list): Response
    {
        Gate::authorize('delete', $list);

        // D-24：戻したときに一覧の元の位置へ出すよう、更新日時を変えない
        $list->timestamps = false;
        $list->delete();

        return response()->noContent();
    }

    /**
     * API-92 削除したリストを戻す（D-260）。所有者だけ。整理で完全に消えた後・他人のリストは404（D-43）。
     */
    public function restore(NoBodyRequest $request, PackingList $list, PackingListService $service): Response
    {
        Gate::authorize('delete', $list);

        $service->restore($request->user(), $list);

        return response()->noContent();
    }
}
