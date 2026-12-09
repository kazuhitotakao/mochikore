<?php

namespace App\Http\Controllers;

use App\Http\Requests\TransferItemsRequest;
use App\Models\PackingList;
use App\Services\ItemTransferService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Gate;

/**
 * 選んだ持ち物を、自分の別のリストへコピー・移動する（F-32、SC-07、D-118）。
 * 画面は元のリストに残るので、移し先（id・title）と件数、元のリストの is_public を返す（D-136で、移しても公開は変わらない）。
 */
class TransferItemsController extends Controller
{
    /**
     * API-51 コピー。
     */
    public function copy(TransferItemsRequest $request, PackingList $list, ItemTransferService $service): JsonResponse
    {
        Gate::authorize('editContents', $list);
        $result = $service->copy($request->user(), $list, ...$this->destination($request));

        return $this->respond($result, 201, $list->isOwnedBy($request->user()));
    }

    /**
     * API-52 移動。
     */
    public function move(TransferItemsRequest $request, PackingList $list, ItemTransferService $service): JsonResponse
    {
        Gate::authorize('editContents', $list);
        $result = $service->move($request->user(), $list, ...$this->destination($request));

        return $this->respond($result, 200, $list->isOwnedBy($request->user()));
    }

    /**
     * @return array{list<int>, int|null, string|null, int|null}
     */
    private function destination(TransferItemsRequest $request): array
    {
        return [
            $request->validated('item_ids'),
            $request->validated('destination_list_id'),
            $request->validated('new_list_title'),
            $request->validated('destination_group_id'),
        ];
    }

    /**
     * @param  array{list: PackingList, count: int, is_public: bool}  $result
     */
    private function respond(array $result, int $status, bool $isOwner): JsonResponse
    {
        // D-53：返すデータは data に入れる
        return (new JsonResource([
            'list' => ['id' => $result['list']->id, 'title' => $result['list']->title],
            'count' => $result['count'],
            // D-202：共同編集のメンバーには元のリストの公開中を返さない（API-07 と同じ）
            'is_public' => $isOwner && $result['is_public'],
        ]))->response()->setStatusCode($status);
    }
}
