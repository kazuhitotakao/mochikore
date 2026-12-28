<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PublicList;
use App\Models\User;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * F-10・SC-11・API-16、C-01〜08、D-01・32・43・48・53・55・56・57・61・95・136。
 */
class ShowPublicPackingListTest extends ListApiTestCase
{
    private const NOT_FOUND = ['message' => 'ページが見つかりません。', 'code' => 'not_found'];

    public function test_匿名でも公開用の項目だけをグループ・持ち物の表示順で返す(): void
    {
        $list = PackingList::factory()->create(['description' => "1行目\n2行目"]);
        $later = PackingListGroup::factory()->for($list)->create(['name' => '後', 'sort_order' => 1]);
        $first = PackingListGroup::factory()->for($list)->create(['name' => '先', 'sort_order' => 0]);
        PackingListGroup::factory()->for($list)->create(['name' => '空', 'sort_order' => 1]);
        PackingListItem::factory()->for($list)->create(['name' => '最後', 'group_id' => $later->id, 'sort_order' => 5]);
        $checked = PackingListItem::factory()->for($list)->create(['name' => 'チェック済み', 'group_id' => $first->id, 'sort_order' => 1, 'is_checked' => true]);
        PackingListItem::factory()->for($list)->create(['name' => '未分類', 'sort_order' => 1]);
        PackingListItem::factory()->for($list)->create(['name' => '削除済み', 'deleted_at' => now(), 'sort_order' => 0]);
        $this->publish($list);
        $originalUpdatedAt = $list->updated_at;
        // D-136：返すのは公開用の写し。グループ・持ち物の番号は写しの番号
        $public = PublicList::with([
            'groups' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
            'items' => fn ($query) => $query->orderBy('sort_order')->orderBy('id'),
        ])->findOrFail($this->publicId($list));
        $groupIds = $public->groups->pluck('id', 'name');

        $this->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk()->assertExactJson([
            'data' => [
                'id' => $this->publicId($list),
                'title' => $list->title,
                'description' => "1行目\n2行目",
                'author_display_name' => null,
                'category' => ['id' => $list->category->id, 'name' => $list->category->name],
                'published_at' => $public->published_at->toJSON(),
                // D-203：数と、見ている人の状態（ログインしていなければ false）
                'likes_count' => 0,
                'copies_count' => 0,
                // D-82：タグを付けていなければ空
                'tags' => [],
                'is_liked' => false,
                'is_owner' => false,
                'groups' => [
                    ['id' => $groupIds['先'], 'name' => '先', 'sort_order' => 0, 'check_mode' => 'normal'],
                    ['id' => $groupIds['後'], 'name' => '後', 'sort_order' => 1, 'check_mode' => 'normal'],
                    ['id' => $groupIds['空'], 'name' => '空', 'sort_order' => 1, 'check_mode' => 'normal'],
                ],
                'items' => [
                    ['id' => $public->items[0]->id, 'name' => 'チェック済み', 'memo' => null, 'group_id' => $groupIds['先'], 'above_group_id' => null, 'sort_order' => 1],
                    ['id' => $public->items[1]->id, 'name' => '未分類', 'memo' => null, 'group_id' => null, 'above_group_id' => null, 'sort_order' => 1],
                    ['id' => $public->items[2]->id, 'name' => '最後', 'memo' => null, 'group_id' => $groupIds['後'], 'above_group_id' => null, 'sort_order' => 5],
                ],
            ],
        ]);
        $this->assertTrue($list->fresh()->updated_at->equalTo($originalUpdatedAt));
        $this->assertTrue($checked->fresh()->is_checked);
    }

    public function test_未認証や無効トークンでも公開リストを読める(): void
    {
        $list = $this->publish(PackingList::factory()->create());
        $this->actingAsUser(User::factory()->unverified()->create())->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk();
        $this->withHeader('Authorization', 'Bearer invalid-token')->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk();
    }

    public function test_全件チェック済みでも全持ち物を返しグループなしにも対応する(): void
    {
        $list = PackingList::factory()->create();
        PackingListItem::factory()->count(3)->for($list)->create(['is_checked' => true]);
        $this->publish($list);
        $response = $this->getJson("/api/public/lists/{$this->publicId($list)}")->assertOk()->assertJsonCount(0, 'data.groups')->assertJsonCount(3, 'data.items');
        foreach ($response->json('data.items') as $item) {
            $this->assertArrayNotHasKey('is_checked', $item);
        }
    }

    public static function hiddenStates(): array
    {
        return ['private' => [false, false], 'moderated' => [false, true], 'inconsistent-public' => [true, true]];
    }

    #[DataProvider('hiddenStates')]
    public function test_本人でも非公開・運営非公開を不存在と同じ404にする(bool $public, bool $moderated): void
    {
        $owner = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create(['moderated_at' => $moderated ? now() : null]);
        if ($public) {
            $this->publish($list);
        }
        $this->getJson("/api/public/lists/{$this->publicId($list)}")->assertNotFound()->assertExactJson(self::NOT_FOUND);
        $this->actingAsUser($owner)->getJson("/api/public/lists/{$this->publicId($list)}")->assertNotFound()->assertExactJson(self::NOT_FOUND);
    }

    public function test_存在しない・不正・削除済みのリストは404(): void
    {
        $list = $this->publish(PackingList::factory()->create());
        $id = $this->publicId($list);
        $list->publicList()->delete();
        foreach ([$id, '999999999', 'abc', '0', '-1'] as $id) {
            $this->getJson("/api/public/lists/{$id}")->assertNotFound()->assertExactJson(self::NOT_FOUND);
        }
    }
}
