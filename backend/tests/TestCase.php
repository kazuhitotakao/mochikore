<?php

namespace Tests;

use App\Models\PackingList;
use App\Services\DailyCleanupService;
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

    /**
     * D-260：削除したリスト・抜けたメンバーを、毎日の整理（maintenance:cleanup）で完全に消す。
     * 整理は消してから10分たったものだけを消すので、時計を進めてから呼ぶ。
     */
    protected function purgeTrash(): void
    {
        $this->travel(PackingList::TRASH_GRACE_MINUTES + 1)->minutes();
        app(DailyCleanupService::class)->run();
    }
}
