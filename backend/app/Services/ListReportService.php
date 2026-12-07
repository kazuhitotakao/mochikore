<?php

namespace App\Services;

use App\Models\ListReport;
use App\Models\PublicList;
use Illuminate\Support\Facades\DB;

class ListReportService
{
    public function create(PublicList $publicList, string $reason): ListReport
    {
        return DB::transaction(function () use ($publicList, $reason) {
            // D-46・48：削除済みの公開内容へ保存しないよう、削除と直列にする（D-196）
            $current = PublicList::listed()->lockForUpdate()->findOrFail($publicList->id);

            return ListReport::create(['public_list_id' => $current->id, 'reason' => $reason]);
        });
    }
}
