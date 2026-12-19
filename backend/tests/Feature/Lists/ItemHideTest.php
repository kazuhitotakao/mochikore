<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use App\Services\ListChangeNotifier;

/**
 * D-250・F-47：項目・グループの非表示（API-11・44 の is_hidden、V-44）。
 * 共同編集のメンバーにも同じに隠し、公開・限定公開のリンク・未チェックの数・チェック済みの削除は見えている分だけを扱う。
 */
class ItemHideTest extends ListApiTestCase
{
    public function test_項目を非表示にして戻せ、版と更新日時は変えず、共同編集のメンバーへ配信する(): void
    {
        $date = now()->subDay()->startOfSecond();
        $list = PackingList::factory()->create(['grouping_revision' => 3, 'updated_at' => $date]);
        $item = PackingListItem::factory()->for($list)->create(['is_checked' => true, 'last_checked_at' => $date]);
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->twice()->with($list->id, null));

        $this->actingAsUser($member)->patchJson("/api/items/{$item->id}", ['is_hidden' => true])
            ->assertOk()->assertJsonPath('data.is_hidden', true)->assertJsonPath('data.is_checked', true);
        $this->assertTrue($item->refresh()->is_hidden);
        $this->assertTrue($date->equalTo($item->last_checked_at));
        $this->assertSame(3, $list->refresh()->grouping_revision);
        $this->assertTrue($date->equalTo($list->updated_at));

        $this->patchJson("/api/items/{$item->id}", ['is_hidden' => false])->assertOk()->assertJsonPath('data.is_hidden', false);
        $this->assertFalse($item->refresh()->is_hidden);
        $this->assertSame(3, $list->refresh()->grouping_revision);
    }

    public function test_項目の非表示は真偽値だけを受け付ける(): void
    {
        $item = PackingListItem::factory()->create();
        $this->actingAsUser($item->packingList->user);

        foreach ([null, 1, 'true', []] as $value) {
            $this->patchJson("/api/items/{$item->id}", ['is_hidden' => $value])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->assertJsonPath('errors.is_hidden.0', '非表示の設定が正しくありません。もう一度操作してください。');
        }
        $this->assertFalse($item->refresh()->is_hidden);

        // 名前だけの変更では、非表示を変えない（C-03）
        $item->forceFill(['is_hidden' => true])->save();
        $this->patchJson("/api/items/{$item->id}", ['name' => '名前だけ'])->assertOk()->assertJsonPath('data.is_hidden', true);
    }

    public function test_ほかの人の項目とグループは非表示にできない(): void
    {
        $item = PackingListItem::factory()->create();
        $group = PackingListGroup::factory()->for($item->packingList)->create();
        $this->actingAsUser(User::factory()->create());

        $this->patchJson("/api/items/{$item->id}", ['is_hidden' => true])->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->patchJson("/api/groups/{$group->id}", ['is_hidden' => true])->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->assertFalse($item->refresh()->is_hidden);
        $this->assertFalse($group->refresh()->is_hidden);
    }

    public function test_グループを非表示にして戻せ、非表示だけなら版と更新日時を変えない(): void
    {
        $date = now()->subDay()->startOfSecond();
        $list = PackingList::factory()->create(['grouping_revision' => 5, 'updated_at' => $date]);
        $group = PackingListGroup::factory()->for($list)->create(['name' => '冬物']);
        $this->actingAsUser($list->user);

        $this->patchJson("/api/groups/{$group->id}", ['is_hidden' => true])
            ->assertOk()->assertJsonPath('data.is_hidden', true)->assertJsonPath('data.name', '冬物');
        $this->assertTrue($group->refresh()->is_hidden);
        $this->assertSame(5, $list->refresh()->grouping_revision);
        $this->assertTrue($date->equalTo($list->updated_at));

        foreach ([null, 0, 'false'] as $value) {
            $this->patchJson("/api/groups/{$group->id}", ['is_hidden' => $value])
                ->assertUnprocessable()
                ->assertJsonPath('errors.is_hidden.0', '非表示の設定が正しくありません。もう一度操作してください。');
        }

        // 名前と一緒に変えたときは、今までどおり名前の変更として版を進める
        $this->patchJson("/api/groups/{$group->id}", ['is_hidden' => false, 'name' => '冬の服'])->assertOk()->assertJsonPath('data.is_hidden', false);
        $this->assertSame(6, $list->refresh()->grouping_revision);
    }

    public function test_内容と整理の画面に非表示を返す(): void
    {
        $list = PackingList::factory()->create();
        $group = PackingListGroup::factory()->for($list)->create(['is_hidden' => true]);
        $item = PackingListItem::factory()->for($list)->create(['is_hidden' => true]);
        $this->actingAsUser($list->user);

        $this->getJson("/api/lists/{$list->id}")->assertOk()
            ->assertJsonPath('data.groups.0.is_hidden', true)
            ->assertJsonPath('data.items.0.is_hidden', true);
        $this->getJson("/api/lists/{$list->id}/grouping")->assertOk()
            ->assertJsonPath('data.groups.0.id', $group->id)
            ->assertJsonPath('data.groups.0.is_hidden', true)
            ->assertJsonPath('data.items.0.id', $item->id)
            ->assertJsonPath('data.items.0.is_hidden', true);
    }

    public function test_一覧の未チェックの数に非表示の項目と非表示のグループの項目を数えない(): void
    {
        $list = PackingList::factory()->create();
        $hiddenGroup = PackingListGroup::factory()->for($list)->create(['is_hidden' => true]);
        PackingListItem::factory()->for($list)->create();
        PackingListItem::factory()->for($list)->create(['is_hidden' => true]);
        PackingListItem::factory()->for($list)->for($hiddenGroup, 'group')->create();

        $this->actingAsUser($list->user)->getJson('/api/lists')->assertOk()
            ->assertJsonPath('data.0.unchecked_items_count', 1);
    }

    public function test_公開と公開内容の更新には見えている分だけを写し、見える項目がなければ公開できない(): void
    {
        $list = PackingList::factory()->create();
        $hiddenGroup = PackingListGroup::factory()->for($list)->create(['name' => '冬物', 'sort_order' => 0, 'is_hidden' => true]);
        $shownGroup = PackingListGroup::factory()->for($list)->create(['name' => '洗面', 'sort_order' => 1]);
        $inHidden = PackingListItem::factory()->for($list)->for($hiddenGroup, 'group')->create(['name' => 'コート']);
        $hidden = PackingListItem::factory()->for($list)->for($shownGroup, 'group')->create(['name' => '水着', 'is_hidden' => true]);
        $this->actingAsUser($list->user);

        $this->postJson("/api/lists/{$list->id}/public-content")
            ->assertUnprocessable()->assertJsonPath('code', 'list_has_no_items');

        PackingListItem::factory()->for($list)->for($shownGroup, 'group')->create(['name' => '歯ブラシ']);
        $this->postJson("/api/lists/{$list->id}/public-content")->assertCreated();
        $public = $this->getJson('/api/public/lists/'.$this->publicId($list))->assertOk();
        $this->assertSame(['洗面'], array_column($public->json('data.groups'), 'name'));
        $this->assertSame(['歯ブラシ'], array_column($public->json('data.items'), 'name'));

        // 公開内容の更新（API-73）も、戻した項目だけを足す
        $hidden->forceFill(['is_hidden' => false])->save();
        $this->putJson("/api/lists/{$list->id}/public-content")->assertOk();
        $public = $this->getJson('/api/public/lists/'.$this->publicId($list))->assertOk();
        $this->assertEqualsCanonicalizing(['歯ブラシ', '水着'], array_column($public->json('data.items'), 'name'));
        $this->assertNotContains($inHidden->name, array_column($public->json('data.items'), 'name'));
    }

    public function test_限定公開のリンクでは非表示の項目とグループを見せず、コピー・取り込みもしない(): void
    {
        $token = 'Hid123Hid123Hid123Hid123Hid123Hi';
        $list = PackingList::factory()->create(['share_token' => $token]);
        $hiddenGroup = PackingListGroup::factory()->for($list)->create(['name' => '冬物', 'is_hidden' => true]);
        PackingListItem::factory()->for($list)->for($hiddenGroup, 'group')->create(['name' => 'コート', 'sort_order' => 1]);
        $hidden = PackingListItem::factory()->for($list)->create(['name' => '水着', 'is_hidden' => true, 'sort_order' => 2]);
        $shown = PackingListItem::factory()->for($list)->create(['name' => 'タオル', 'sort_order' => 3]);

        $this->getJson("/api/shared/lists/{$token}")->assertOk()
            ->assertJsonPath('data.groups', [])
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.name', 'タオル');

        $user = User::factory()->create();
        $copyId = $this->actingAsUser($user)->postJson("/api/shared/lists/{$token}/copy")->assertCreated()->json('data.id');
        $copy = PackingList::findOrFail($copyId);
        $this->assertSame(['タオル'], $copy->items()->pluck('name')->all());
        $this->assertSame(0, $copy->groups()->count());

        $target = PackingList::factory()->for($user)->create();
        $this->postJson("/api/shared/lists/{$token}/items/import", [
            'item_ids' => [$hidden->id], 'destination_list_id' => $target->id,
        ])->assertUnprocessable()->assertJsonPath('code', 'validation_error');
        $this->postJson("/api/shared/lists/{$token}/items/import", [
            'item_ids' => [$shown->id], 'destination_list_id' => $target->id,
        ])->assertCreated();
        $this->assertSame(['タオル'], $target->items()->pluck('name')->all());
    }

    public function test_自分の複製では非表示の項目とグループを非表示のまま写す(): void
    {
        $list = PackingList::factory()->create();
        $hiddenGroup = PackingListGroup::factory()->for($list)->create(['name' => '冬物', 'is_hidden' => true]);
        PackingListItem::factory()->for($list)->for($hiddenGroup, 'group')->create(['name' => 'コート', 'sort_order' => 1]);
        PackingListItem::factory()->for($list)->create(['name' => '水着', 'is_hidden' => true, 'sort_order' => 2]);
        PackingListItem::factory()->for($list)->create(['name' => 'タオル', 'sort_order' => 3]);

        $id = $this->actingAsUser($list->user)->postJson("/api/lists/{$list->id}/duplicate", ['title' => '複製'])
            ->assertCreated()->json('data.id');
        $copy = PackingList::findOrFail($id);
        $this->assertTrue($copy->groups()->sole()->is_hidden);
        $this->assertSame(
            ['コート' => false, '水着' => true, 'タオル' => false],
            $copy->items()->orderBy('sort_order')->pluck('is_hidden', 'name')->all(),
        );
    }

    public function test_チェック済みの削除は非表示の項目と非表示のグループの項目を消さない(): void
    {
        $list = PackingList::factory()->create();
        $hiddenGroup = PackingListGroup::factory()->for($list)->create(['is_hidden' => true]);
        $hidden = PackingListItem::factory()->for($list)->create(['is_checked' => true, 'is_hidden' => true]);
        $inHidden = PackingListItem::factory()->for($list)->for($hiddenGroup, 'group')->create(['is_checked' => true]);
        $shown = PackingListItem::factory()->for($list)->create(['is_checked' => true]);
        $this->actingAsUser($list->user);
        $url = "/api/lists/{$list->id}/items/bulk-delete";

        foreach ([$hidden, $inHidden] as $item) {
            $this->postJson($url, ['item_ids' => [$shown->id, $item->id], 'group_ids' => [], 'checked_only' => true])
                ->assertUnprocessable()->assertJsonPath('code', 'validation_error');
        }
        $this->assertSame(3, $list->items()->count());

        $this->postJson($url, ['item_ids' => [$shown->id], 'group_ids' => [], 'checked_only' => true])->assertOk();
        $this->assertSame([$hidden->id, $inHidden->id], $list->items()->orderBy('id')->pluck('id')->all());
    }

    public function test_非表示の項目だけのグループは空のグループとしてチェックでき、項目を戻すと記録を外す(): void
    {
        $list = PackingList::factory()->create();
        $group = PackingListGroup::factory()->for($list)->create();
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create(['is_hidden' => true]);
        $this->actingAsUser($list->user);

        $this->patchJson("/api/groups/{$group->id}/check", ['is_checked' => true])->assertNoContent();
        $this->assertTrue($group->refresh()->is_checked);

        $this->patchJson("/api/items/{$item->id}", ['is_hidden' => false])->assertOk();
        $this->assertFalse($group->refresh()->is_checked);
        $this->patchJson("/api/groups/{$group->id}/check", ['is_checked' => true])
            ->assertUnprocessable()->assertJsonPath('code', 'validation_error');
    }
}
