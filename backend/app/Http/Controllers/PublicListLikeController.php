<?php

namespace App\Http\Controllers;

use App\Http\Requests\NoBodyRequest;
use App\Models\PublicList;
use App\Services\PublicReactionService;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-84・85 公開リストへのいいね（D-203）。押した後の状態と数を返し、画面はその数を出す。
 */
class PublicListLikeController extends Controller
{
    public function update(NoBodyRequest $request, PublicList $publicList, PublicReactionService $service): JsonResource
    {
        return new JsonResource($service->like($request->user(), $publicList));
    }

    public function destroy(NoBodyRequest $request, PublicList $publicList, PublicReactionService $service): JsonResource
    {
        return new JsonResource($service->unlike($request->user(), $publicList));
    }
}
