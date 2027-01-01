<?php

namespace App\Http\Controllers;

use App\Http\Requests\ReadListPhotoRequest;
use App\Services\PhotoReadingService;
use Illuminate\Http\JsonResponse;

class ReadListPhotoController extends Controller
{
    /**
     * API-99 写真1枚に書いてある項目を読み取る（F-53、SC-22-3、D-305）。リストは変えない。
     */
    public function __invoke(ReadListPhotoRequest $request, PhotoReadingService $service): JsonResponse
    {
        return response()->json(['data' => $service->read($request->user(), $request->photo(), $request->mode())]);
    }
}
