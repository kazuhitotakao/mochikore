<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;

/**
 * API-07 自分のリストの内容（F-02・F-05、D-43・D-67）。
 */
class ShowPackingListTest extends ListApiTestCase
{
    private const NOT_FOUND = [
        'message' => 'ページが見つかりません。',
        'code' => 'not_found',
    ];

    public function test_リスト本体とグループ・持ち物を表示順で返す(): void
    {
        $user = User::factory()->create();
        $list = PackingList::factory()->for($user)->create([
            'title' => '旅行',
            'description' => "1行目\n2行目",
            'category_id' => $this->categoryId('旅行・お泊まり'),
            'grouping_revision' => 3,
        ]);
        $later = PackingListGroup::factory()->for($list)->create(['name' => '服', 'sort_order' => 1]);
        $first = PackingListGroup::factory()->for($list)->create(['name' => '洗面', 'sort_order' => 0]);
        $b = PackingListItem::factory()->for($list)->create(['name' => 'B', 'sort_order' => 2, 'group_id' => $later->id]);
        $a = PackingListItem::factory()->for($list)->create(['name' => 'A', 'sort_order' => 1, 'is_checked' => true]);
        // 同じ番号ならidの小さい順
        $c = PackingListItem::factory()->for($list)->create(['name' => 'C', 'sort_order' => 2]);
        PackingListItem::factory()->for($list)->create(['name' => '削除済み', 'sort_order' => 0, 'deleted_at' => now()]);

        $this->actingAsUser($user)->getJson("/api/lists/{$list->id}")
            ->assertOk()
            ->assertExactJson([
                'data' => [
                    'id' => $list->id,
                    'title' => '旅行',
                    'description' => "1行目\n2行目",
                    'category' => ['id' => $this->categoryId('旅行・お泊まり'), 'name' => '旅行・お泊まり'],
                    // D-286：選んでいなければカテゴリーの初期設定（買い物だけオン）
                    'is_recurring' => false,
                    'is_recurring_chosen' => false,
                    'is_public' => false,
                    'moderated_at' => null,
                    'updated_at' => $list->updated_at->toJSON(),
                    // D-198：自分のリスト一覧へ戻ったときに、作成日の並びにも置くため
                    'created_at' => $list->created_at->toJSON(),
                    'grouping_revision' => 3,
                    // D-114：限定公開のリンクを作っていなければ null
                    'share_token' => null,
                    // D-136：公開していなければ null
                    'public_updated_at' => null,
                    'public_list_id' => null,
                    // D-119：所有者で、共同編集のメンバーも招待リンクもない
                    'is_owner' => true,
                    // D-279：見ている本人の利用者ID
                    'viewer_id' => $user->id,
                    // D-309：写真の読み取りを使えるか
                    'can_use_ai' => false,
                    'member_count' => 0,
                    // D-268：個人用のリストでは空
                    'members' => [],
                    'invite_token' => null,
                    'invite_expires_at' => null,
                    'groups' => [
                        ['id' => $first->id, 'name' => '洗面', 'sort_order' => 0, 'is_checked' => false, 'check_mode' => 'normal', 'is_hidden' => false],
                        ['id' => $later->id, 'name' => '服', 'sort_order' => 1, 'is_checked' => false, 'check_mode' => 'normal', 'is_hidden' => false],
                    ],
                    'items' => [
                        ['id' => $a->id, 'name' => 'A', 'memo' => null, 'group_id' => null, 'above_group_id' => null, 'sort_order' => 1, 'is_checked' => true, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null, 'purchase_interval_days' => null, 'checked_by' => null, 'edited_by' => null],
                        ['id' => $b->id, 'name' => 'B', 'memo' => null, 'group_id' => $later->id, 'above_group_id' => null, 'sort_order' => 2, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null, 'purchase_interval_days' => null, 'checked_by' => null, 'edited_by' => null],
                        ['id' => $c->id, 'name' => 'C', 'memo' => null, 'group_id' => null, 'above_group_id' => null, 'sort_order' => 2, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null, 'purchase_interval_days' => null, 'checked_by' => null, 'edited_by' => null],
                    ],
                ],
            ]);
    }

    public function test_共同編集のメンバーには、所有者ではなくメンバー本人の利用者の番号を返す(): void
    {
        // D-279：リストの上の買い足し候補の見送りは、見ている本人ごとに端末へ覚える。所有者のIDを返すと、メンバーどうしで混ざる
        $owner = User::factory()->create();
        $member = User::factory()->create();
        $list = PackingList::factory()->for($owner)->create();
        $list->members()->create(['user_id' => $member->id]);

        $this->actingAsUser($member)->getJson("/api/lists/{$list->id}")
            ->assertOk()
            ->assertJsonPath('data.is_owner', false)
            ->assertJsonPath('data.viewer_id', $member->id);
        // 同じテストの中で人を替えるので、前の人を覚えたままにしない
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($owner)->getJson("/api/lists/{$list->id}")
            ->assertOk()
            ->assertJsonPath('data.is_owner', true)
            ->assertJsonPath('data.viewer_id', $owner->id);
    }

    public function test_他人のリストは、公開中でも存在しないリストと同じ404(): void
    {
        // D-43：そのIDのリストがあることを知らせない。公開リストは公開用のAPI-16で見る
        $user = User::factory()->create();
        $othersList = $this->publish(PackingList::factory()->create());

        $this->actingAsUser($user)->getJson("/api/lists/{$othersList->id}")
            ->assertNotFound()
            ->assertExactJson(self::NOT_FOUND);
        $this->actingAsUser($user)->getJson('/api/lists/999999')
            ->assertNotFound()
            ->assertExactJson(self::NOT_FOUND);
        $this->actingAsUser($user)->getJson('/api/lists/abc')
            ->assertNotFound()
            ->assertExactJson(self::NOT_FOUND);
    }

    public function test_メール未認証なら、リストがあってもなくても同じ403(): void
    {
        // D-43：未認証の人に、他人のリストのIDがあるかを知られないようにする
        $user = User::factory()->unverified()->create();
        $othersList = PackingList::factory()->create();

        foreach ([$othersList->id, 999999] as $id) {
            $this->actingAsUser($user)->getJson("/api/lists/{$id}")
                ->assertForbidden()
                ->assertJsonPath('code', 'email_not_verified');
        }
    }

    public function test_ログインしていなければ、リストがあってもなくても同じ401(): void
    {
        $list = PackingList::factory()->create();

        foreach ([$list->id, 999999] as $id) {
            $this->getJson("/api/lists/{$id}")
                ->assertUnauthorized()
                ->assertJsonPath('code', 'unauthenticated');
        }
    }
}
