<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\SavedGroup;
use App\Models\User;
use App\Services\ListChangeNotifier;

class ItemRepeatTest extends ListApiTestCase
{
    public function test_グループの全項目を一度に繰り返し利用にし、あとから足す項目には設定しない(): void
    {
        $date = now()->subDay()->startOfSecond();
        $list = PackingList::factory()->create(['grouping_revision' => 4, 'updated_at' => $date]);
        $group = PackingListGroup::factory()->for($list)->create();
        $checked = PackingListItem::factory()->for($list)->for($group, 'group')->create([
            'is_checked' => true, 'last_checked_at' => $date,
        ]);
        $other = PackingListItem::factory()->for($list)->create();
        $deleted = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $deleted->delete();
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($list->id, null));

        $url = "/api/groups/{$group->id}/repeat-items";
        $this->actingAsUser($member)->postJson($url, ['item_ids' => [$other->id]])->assertUnprocessable();
        $this->postJson($url)->assertOk()->assertExactJson(['data' => ['item_ids' => [$checked->id]]]);
        $this->postJson($url)->assertOk();

        $this->assertTrue($checked->refresh()->is_repeating);
        $this->assertTrue($checked->is_checked);
        $this->assertTrue($date->equalTo($checked->last_checked_at));
        $this->assertFalse($other->refresh()->is_repeating);
        $this->assertFalse($deleted->refresh()->is_repeating);
        $this->assertSame(4, $list->refresh()->grouping_revision);
        $this->assertTrue($date->equalTo($list->updated_at));
        $this->assertSame('normal', $group->refresh()->check_mode->value);

        $newItem = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $this->assertFalse($newItem->refresh()->is_repeating);
        $checked->group_id = null;
        $checked->save();
        $this->assertNull($checked->refresh()->group_id);
        $this->assertTrue($checked->refresh()->is_repeating);
    }

    public function test_自分だけのグループの一括設定は本人だけができ、共有メンバーへ配信しない(): void
    {
        $list = PackingList::factory()->create();
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        $group = PackingListGroup::factory()->for($list)->create(['private_user_id' => $member->id]);
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $url = "/api/groups/{$group->id}/repeat-items";
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldNotReceive('notify'));

        $this->actingAsUser($list->user)->postJson($url)->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($member)->postJson($url)->assertOk()->assertJsonPath('data.item_ids', [$item->id]);
        $this->assertTrue($item->refresh()->is_repeating);
    }

    public function test_既存グループの繰り返し利用を復元用の項目や公開内容と保存候補にも引き継ぐ(): void
    {
        $list = PackingList::factory()->create();
        $date = now()->subDays(2)->startOfSecond();
        $group = PackingListGroup::factory()->for($list)->create(['check_mode' => 'repeat']);
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create([
            'is_checked' => true, 'last_checked_at' => $date,
        ]);
        $deleted = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $deleted->delete();
        $normal = PackingListItem::factory()->for($list)->create();
        $saved = SavedGroup::factory()->for($list->user)->create(['check_mode' => 'repeat']);
        $saved->items()->create(['name' => '着替え', 'sort_order' => 0]);
        $this->publish($list);

        $migration = require database_path('migrations/2026_12_18_204759_move_group_repetition_to_items.php');
        $migration->up();
        $migration->up();

        $this->assertTrue($item->refresh()->is_repeating);
        $this->assertTrue($item->is_checked);
        $this->assertTrue($date->equalTo($item->last_checked_at));
        $this->assertTrue($deleted->refresh()->is_repeating);
        $this->assertFalse($normal->refresh()->is_repeating);
        $this->assertSame('normal', $group->refresh()->check_mode->value);
        $this->assertTrue($saved->items()->sole()->is_repeating);
        $this->assertSame('normal', $saved->refresh()->check_mode->value);
        $this->getJson('/api/public/lists/'.$this->publicId($list))->assertOk()
            ->assertJsonPath('data.groups.0.check_mode', 'normal')
            ->assertJsonPath('data.items.0.is_repeating', true);
    }

    public function test_移行の後に残ったrepeatも、同じ決まりで中の項目へ移す(): void
    {
        // D-248：D-243 の移行の後に、旧画面から保存された分
        $list = PackingList::factory()->create();
        $date = now()->subDays(2)->startOfSecond();
        $group = PackingListGroup::factory()->for($list)->create(['check_mode' => 'repeat']);
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create([
            'is_checked' => true, 'last_checked_at' => $date,
        ]);
        $deleted = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $deleted->delete();
        $normal = PackingListItem::factory()->for($list)->create();
        $saved = SavedGroup::factory()->for($list->user)->create(['check_mode' => 'repeat']);
        $saved->items()->create(['name' => '着替え', 'sort_order' => 0]);
        $this->publish($list);

        $migration = require database_path('migrations/2026_12_19_150110_move_remaining_group_repetition_to_items.php');
        $migration->up();
        $migration->up();

        $this->assertTrue($item->refresh()->is_repeating);
        $this->assertTrue($item->is_checked);
        $this->assertTrue($date->equalTo($item->last_checked_at));
        $this->assertTrue($deleted->refresh()->is_repeating);
        $this->assertFalse($normal->refresh()->is_repeating);
        $this->assertSame('normal', $group->refresh()->check_mode->value);
        $this->assertTrue($saved->items()->sole()->is_repeating);
        $this->assertSame('normal', $saved->refresh()->check_mode->value);
        $this->getJson('/api/public/lists/'.$this->publicId($list))->assertOk()
            ->assertJsonPath('data.groups.0.check_mode', 'normal')
            ->assertJsonPath('data.items.0.is_repeating', true);
    }

    public function test_共同編集の人が項目の設定だけを変え、前回のチェック日を保持できる(): void
    {
        $list = PackingList::factory()->create();
        $group = PackingListGroup::factory()->for($list)->create();
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create([
            'last_checked_at' => now()->subDay()->startOfSecond(),
        ]);
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);

        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($list->id, null));
        $this->actingAsUser($member)->patchJson("/api/items/{$item->id}", ['is_repeating' => true])
            ->assertOk()
            ->assertJsonPath('data.is_repeating', true)
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', $item->last_checked_at->toJSON());

        $this->app['auth']->forgetGuards();
        $this->actingAsUser($list->user)->getJson("/api/lists/{$list->id}")
            ->assertOk()->assertJsonPath('data.items.0.is_repeating', true);
    }

    public function test_未分類の設定をオンとオフにでき、チェックの取り消しで前回に戻る(): void
    {
        $list = PackingList::factory()->create();
        $before = now()->subDays(2)->startOfSecond();
        $item = PackingListItem::factory()->for($list)->create(['last_checked_at' => $before]);
        $url = "/api/items/{$item->id}";
        $this->actingAsUser($list->user);

        foreach ([null, 1, 'true'] as $invalid) {
            $this->patchJson($url, ['is_repeating' => $invalid])->assertUnprocessable()->assertJsonValidationErrors('is_repeating');
        }
        $this->patchJson($url, ['is_repeating' => true])->assertOk()->assertJsonPath('data.is_repeating', true);
        $this->patchJson($url, ['is_checked' => true])->assertOk()->assertJsonPath('data.is_repeating', true);
        $this->patchJson($url, ['is_checked' => false])->assertOk()->assertJsonPath('data.last_checked_at', $before->toJSON());
        $this->patchJson($url, ['is_repeating' => false])->assertOk()->assertJsonPath('data.is_repeating', false);
    }

    public function test_チェック済みの削除は繰り返し利用の項目を残し、確認後に状態が変わった場合は削除を断る(): void
    {
        $list = PackingList::factory()->create();
        $normal = PackingListGroup::factory()->for($list)->create();
        $repeat = PackingListGroup::factory()->for($list)->create(['check_mode' => 'repeat']);
        $milk = PackingListItem::factory()->for($list)->for($normal, 'group')->create(['is_checked' => true, 'is_repeating' => true]);
        $eggs = PackingListItem::factory()->for($list)->create(['is_checked' => true, 'is_repeating' => true]);
        $bag = PackingListItem::factory()->for($list)->for($repeat, 'group')->create(['is_checked' => true]);
        $cake = PackingListItem::factory()->for($list)->for($normal, 'group')->create(['is_checked' => true]);
        $this->actingAsUser($list->user);
        $url = "/api/lists/{$list->id}/items/bulk-delete";

        foreach ([$milk, $eggs, $bag] as $protected) {
            $this->postJson($url, ['item_ids' => [$cake->id, $protected->id], 'group_ids' => [], 'checked_only' => true])
                ->assertUnprocessable()->assertJsonValidationErrors('item_ids');
            $this->assertNotSoftDeleted($cake);
            $this->assertNotSoftDeleted($protected);
        }
        $this->postJson($url, ['item_ids' => [$cake->id], 'group_ids' => [], 'checked_only' => true])->assertOk();
        $this->assertSoftDeleted($cake);
        $this->patchJson("/api/items/{$milk->id}", ['is_checked' => false])->assertOk()->assertJsonPath('data.is_repeating', true);
    }

    public function test_一般公開は公開時の設定だけを保存し、コピーには設定を引き継ぐ(): void
    {
        $list = PackingList::factory()->create();
        $item = PackingListItem::factory()->for($list)->create([
            'is_checked' => true, 'is_repeating' => true, 'last_checked_at' => now(),
        ]);
        $this->publish($list);
        $item->update(['is_repeating' => false]);
        $publicUrl = '/api/public/lists/'.$this->publicId($list);

        $this->getJson($publicUrl)->assertOk()
            ->assertJsonPath('data.items.0.is_repeating', true)
            ->assertJsonMissingPath('data.items.0.is_checked')
            ->assertJsonMissingPath('data.items.0.last_checked_at');
        $copyId = $this->actingAsUser(User::factory()->create())->postJson("{$publicUrl}/copy")->assertCreated()->json('data.id');
        $copy = PackingList::findOrFail($copyId)->items()->sole();
        $this->assertTrue($copy->is_repeating);
        $this->assertFalse($copy->is_checked);
        $this->assertNull($copy->last_checked_at);
    }
}
