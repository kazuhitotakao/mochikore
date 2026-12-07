<?php

namespace App\Http\Controllers;

use App\Http\Requests\StoreListReportRequest;
use App\Models\PublicList;
use App\Services\ListReportService;
use Illuminate\Http\Response;

class ListReportController extends Controller
{
    public function store(StoreListReportRequest $request, PublicList $publicList, ListReportService $service): Response
    {
        $service->create($publicList, $request->validated('reason'));

        return response()->noContent();
    }
}
