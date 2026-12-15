<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\User;

/**
 * API-05 自分のリスト一覧（F-02、D-24・D-63）。
 */
class PackingListIndexTest extends ListApiTestCase
{
    public function test_自分のリストだけを、更新が新しい順に返す(): void
    {
        $user = User::factory()->create();
        $old = PackingList::factory()->for($user)->create(['title' => '古い', 'updated_at' => now()->subDays(2)]);
        $new = PackingList::factory()->for($user)->create([
            'title' => '新しい',
            'description' => 'メモ',
            'category_id' => $this->categoryId('買い物'),
            'updated_at' => now()->subDay(),
        ]);
        $this->publish($new);
        // 同じ更新日時なら、新しく作った（idが大きい）順
        $sameTimeA = PackingList::factory()->for($user)->create(['updated_at' => $old->updated_at]);
        PackingList::factory()->create(['title' => 'ほかの人のリスト']);

        $response = $this->actingAsUser($user)->getJson('/api/lists')->assertOk();

        $this->assertSame([$new->id, $sameTimeA->id, $old->id], array_column($response->json('data'), 'id'));
        $this->assertSame([
            'id' => $new->id,
            'title' => '新しい',
            'description' => 'メモ',
            'category' => ['id' => $this->categoryId('買い物'), 'name' => '買い物'],
            'items_count' => 0,
            // D-187：未チェックの数
            'unchecked_items_count' => 0,
            'is_public' => true,
            'public_list_id' => $this->publicId($new),
            'has_share_link' => false,
            // D-119：自分のリストで、共同編集のメンバーはいない
            'is_owner' => true,
            'member_count' => 0,
            // D-138：招待リンクを作っていない
            'is_inviting' => false,
            'updated_at' => $new->updated_at->toJSON(),
            // D-170：作成日と、自分で並べた順の位置（まだ並べていない）
            'created_at' => $new->created_at->toJSON(),
            'sort_order' => null,
            // D-218：ピン留めしていない
            'is_pinned' => false,
            'is_hidden' => false,
        ], $response->json('data.0'));
        // D-170：初めの並び順を一緒に返す
        $response->assertJsonPath('meta.list_sort', 'updated_newest');
    }

    public function test_持ち物の件数は削除済みを数えない(): void
    {
        $user = User::factory()->create();
        $list = PackingList::factory()->for($user)->create();
        PackingListItem::factory()->count(2)->for($list)->create();
        PackingListItem::factory()->for($list)->create(['deleted_at' => now()]);

        $this->actingAsUser($user)->getJson('/api/lists')
            ->assertOk()
            ->assertJsonPath('data.0.items_count', 2);
    }

    public function test_未チェックの数は削除済みとチェック済みを数えない(): void
    {
        // D-187：カードの右に出す未チェックの数。項目がないリスト・全部チェック済みのリストは0
        $user = User::factory()->create();
        $list = PackingList::factory()->for($user)->create(['updated_at' => now()]);
        PackingListItem::factory()->count(3)->for($list)->create();
        PackingListItem::factory()->count(2)->for($list)->create(['is_checked' => true]);
        PackingListItem::factory()->for($list)->create(['deleted_at' => now()]);
        $allChecked = PackingList::factory()->for($user)->create(['updated_at' => now()->subDay()]);
        PackingListItem::factory()->for($allChecked)->create(['is_checked' => true]);
        $empty = PackingList::factory()->for($user)->create(['updated_at' => now()->subDays(2)]);

        $response = $this->actingAsUser($user)->getJson('/api/lists')->assertOk();

        $this->assertSame([$list->id, $allChecked->id, $empty->id], array_column($response->json('data'), 'id'));
        $this->assertSame([5, 1, 0], array_column($response->json('data'), 'items_count'));
        $this->assertSame([3, 0, 0], array_column($response->json('data'), 'unchecked_items_count'));
    }

    public function test_参加しているリストも未チェックの数を返す(): void
    {
        // D-187・D-119：共同編集のメンバーにも、所有者と同じ数を返す
        $owner = User::factory()->create();
        $member = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);
        PackingListItem::factory()->count(2)->for($list)->create();
        PackingListItem::factory()->for($list)->create(['is_checked' => true]);

        $this->actingAsUser($member)->getJson('/api/lists')
            ->assertOk()
            ->assertJsonPath('data.0.is_owner', false)
            ->assertJsonPath('data.0.unchecked_items_count', 2);
    }

    public function test_リストがなければ空の配列を返す(): void
    {
        $user = User::factory()->create();

        $this->actingAsUser($user)->getJson('/api/lists')
            ->assertOk()
            ->assertExactJson(['data' => [], 'meta' => [
                'list_sort' => 'updated_newest',
                // D-204：公開リストがなければ件数・合計とも0
                'public_lists_summary' => ['lists_count' => 0, 'likes_count' => 0, 'copies_count' => 0],
            ]]);
    }

    public function test_ログインしていなければ401(): void
    {
        $this->getJson('/api/lists')->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');
    }

    public function test_メール未認証なら403(): void
    {
        $user = User::factory()->unverified()->create();
        PackingList::factory()->for($user)->create();

        $this->actingAsUser($user)->getJson('/api/lists')
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');
    }
}
