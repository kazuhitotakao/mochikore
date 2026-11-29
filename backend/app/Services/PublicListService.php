<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PublicList;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * D-136：公開は、公開した時点の内容を写した雛形にする。公開する・公開内容を更新する・公開をやめるを扱う。
 * どの操作も元のリストの行をロックしてから行い、持ち物の削除・招待・運営の非公開と直列にする（D-50・D-119・D-48）。
 */
class PublicListService
{
    /**
     * API-14 の公開・非公開。すでにその状態なら何もしない（公開中に公開を送っても、公開内容は更新しない）。
     */
    public function updateVisibility(PackingList $list, bool $isPublic): PackingList
    {
        return DB::transaction(function () use ($list, $isPublic) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            $current = PublicList::whereKey($locked->id)->lockForUpdate()->first();

            if ($isPublic && $current === null) {
                $this->ensurePublishable($locked);
                $this->writeSnapshot($locked, now());
                // D-24：公開範囲が変わったときだけ、自分のリスト一覧の順番（更新日時）を変える
                $locked->touch();
            } elseif (! $isPublic && $current !== null) {
                $current->delete();
                $locked->touch();
            }

            return $locked->load('publicList');
        });
    }

    /**
     * API-73 公開内容を、今のリストの内容で置き換える。最初に公開した日時（一覧の並び、D-23）は変えない。
     * 公開していないリストは、置き換える公開内容がないので404にする（画面は読み直す）。
     * 公開内容はリストの内容そのものではないので、自分のリスト一覧の順番（D-24）は変えない。
     */
    public function refresh(PackingList $list): PackingList
    {
        return DB::transaction(function () use ($list) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            $current = PublicList::whereKey($locked->id)->lockForUpdate()->first() ?? abort(404);
            $this->ensurePublishable($locked);

            $publishedAt = $current->published_at;
            $current->delete();
            $this->writeSnapshot($locked, $publishedAt);

            return $locked->load('publicList');
        });
    }

    /**
     * D-48・D-136：運営が非公開にしたとき、公開用の写しを消す。元のリストはロック済みで呼ぶ。
     */
    public function removeLocked(PackingList $locked): void
    {
        PublicList::whereKey($locked->id)->delete();
    }

    /**
     * 元のリストの今の内容を、公開用の写しとして保存する。チェック状態・前回チェックした日・チェックした人・
     * 空のグループのチェック・削除した持ち物は写さない（D-136）。グループと持ち物は API-07 と同じ並びで写す。
     * 元のリストはロックした後で呼ぶ（分類の保存の途中を写さない、D-61）。
     */
    public function writeSnapshot(PackingList $list, Carbon $publishedAt): PublicList
    {
        $public = $list->publicList()->create([
            'title' => $list->title,
            'description' => $list->description,
            'category_id' => $list->category_id,
            'published_at' => $publishedAt,
            'content_updated_at' => now(),
        ]);

        $groupIds = [];
        foreach ($list->groups()->orderBy('sort_order')->orderBy('id')->get() as $group) {
            $groupIds[$group->id] = $public->groups()->create([
                'name' => $group->name,
                'sort_order' => $group->sort_order,
                'check_mode' => $group->check_mode,
            ])->id;
        }

        // 持ち物は最大2,000件（D-97）なので、まとめて入れる
        $items = $list->items()->orderBy('sort_order')->orderBy('id')->get(['name', 'memo', 'group_id', 'sort_order']);
        foreach ($items->chunk(500) as $chunk) {
            $public->items()->insert($chunk->map(fn ($item) => [
                'packing_list_id' => $public->packing_list_id,
                'group_id' => $item->group_id === null ? null : $groupIds[$item->group_id],
                'name' => $item->name,
                // D-141：メモも写す。公開した後に元のメモを変えても、写しは変わらない
                'memo' => $item->memo,
                'sort_order' => $item->sort_order,
            ])->values()->all());
        }

        return $public;
    }

    /**
     * 公開と公開内容の更新の条件（D-48・D-50・D-119）。
     */
    private function ensurePublishable(PackingList $locked): void
    {
        if ($locked->moderated_at !== null) {
            throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
        }

        if (! $locked->items()->exists()) {
            throw new ApiException(ApiErrorCode::ListHasNoItems, '公開するには持ち物が1件以上必要です。');
        }

        // D-119：共同編集中のリストは非公開だけ。招待と同時に押されても、同じ親のロックで片方を断る
        if ($locked->isCollaborative()) {
            throw new ApiException(ApiErrorCode::ListCollaborative, '共同編集中のリストは公開できません。');
        }
    }
}
