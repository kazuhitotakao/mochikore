<?php

namespace Tests;

use App\Models\PackingList;
use App\Services\PublicListService;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Carbon;

abstract class TestCase extends BaseTestCase
{
    protected function publicId(PackingList $list): int
    {
        return $list->publicList()->value('id') ?? PHP_INT_MAX;
    }

    /**
     * D-136：リストの今の内容で公開用の写しを作る（API-14 の公開と同じ写し方）。持ち物・グループを作った後で呼ぶ。
     * テストの準備なので、持ち物0件などの公開の条件は確かめない。
     */
    protected function publish(PackingList $list, ?Carbon $publishedAt = null): PackingList
    {
        app(PublicListService::class)->writeSnapshot($list, $publishedAt ?? now());

        return $list->unsetRelation('publicList');
    }
}
