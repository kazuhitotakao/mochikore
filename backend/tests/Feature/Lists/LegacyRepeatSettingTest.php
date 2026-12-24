<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\SavedGroup;
use App\Models\User;
use App\Services\ListChangeNotifier;

/**
 * D-264：繰り返し利用の設定（D-242・D-243）をやめた。列 is_repeating は残すが、読み書きしない。
 * 開いたままの旧画面が送る設定（API-11 の is_repeating・API-90）は、エラーにせず受け取って何も変えない。
 */
class LegacyRepeatSettingTest extends ListApiTestCase
{
    public function test_旧画面の全項目に繰り返しを設定は、何も変えずに中の項目の番号を返す(): void
    {
        $date = now()->subDay()->startOfSecond();
        $list = PackingList::factory()->create(['grouping_revision' => 4, 'updated_at' => $date]);
        $group = PackingListGroup::factory()->for($list)->create();
        $checked = PackingListItem::factory()->for($list)->for($group, 'group')->create([
            'is_checked' => true, 'last_checked_at' => $date, 'sort_order' => 1,
        ]);
        $other = PackingListItem::factory()->for($list)->create(['sort_order' => 2]);
        $deleted = PackingListItem::factory()->for($list)->for($group, 'group')->create(['sort_order' => 3]);
        $deleted->delete();
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        // 何も変えないので、共同編集のメンバーへ合図を出さない
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldNotReceive('notify'));

        $url = "/api/groups/{$group->id}/repeat-items";
        $this->actingAsUser($member)->postJson($url, ['item_ids' => [$other->id]])->assertUnprocessable();
        $this->postJson($url)->assertOk()->assertExactJson(['data' => ['item_ids' => [$checked->id]]]);

        $this->assertDatabaseMissing('packing_list_items', ['is_repeating' => true]);
        $this->assertTrue($checked->refresh()->is_checked);
        $this->assertTrue($date->equalTo($checked->last_checked_at));
        $this->assertSame(4, $list->refresh()->grouping_revision);
        $this->assertTrue($date->equalTo($list->updated_at));
    }

    public function test_旧画面の全項目に繰り返しを設定も、ほかのメンバーの自分だけのグループには送れない(): void
    {
        $list = PackingList::factory()->create();
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        $group = PackingListGroup::factory()->for($list)->create(['private_user_id' => $member->id]);
        $item = PackingListItem::factory()->for($list)->for($group, 'group')->create();
        $url = "/api/groups/{$group->id}/repeat-items";

        $this->actingAsUser($list->user)->postJson($url)->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($member)->postJson($url)->assertOk()->assertJsonPath('data.item_ids', [$item->id]);
        $this->app['auth']->forgetGuards();
        $this->actingAsUser(User::factory()->create())->postJson($url)->assertNotFound();
        $this->assertDatabaseMissing('packing_list_items', ['is_repeating' => true]);
    }

    public function test_旧画面のis_repeatingは受け取るが、設定を変えず応答にも返さない(): void
    {
        $list = PackingList::factory()->create();
        $before = now()->subDays(2)->startOfSecond();
        $item = PackingListItem::factory()->for($list)->create(['last_checked_at' => $before]);
        // D-264 より前に繰り返し利用にしていた項目は、列に残したまま変えない
        $frozen = PackingListItem::factory()->for($list)->create(['is_repeating' => true]);
        $member = User::factory()->create();
        $list->members()->create(['user_id' => $member->id]);
        $url = "/api/items/{$item->id}";
        $this->actingAsUser($member);

        // V-43：形の違うものは、今までどおり断る
        foreach ([null, 1, 'true'] as $invalid) {
            $this->patchJson($url, ['is_repeating' => $invalid])->assertUnprocessable()->assertJsonValidationErrors('is_repeating');
        }
        $this->patchJson($url, ['is_repeating' => true])->assertOk()
            ->assertJsonMissingPath('data.is_repeating')
            ->assertJsonPath('data.is_checked', false)
            ->assertJsonPath('data.last_checked_at', $before->toJSON());
        $this->patchJson($url, ['is_repeating' => true, 'is_checked' => true])->assertOk()->assertJsonPath('data.is_checked', true);
        $this->patchJson("/api/items/{$frozen->id}", ['is_repeating' => false])->assertOk();

        $this->assertDatabaseHas('packing_list_items', ['id' => $item->id, 'is_repeating' => false, 'is_checked' => true]);
        $this->assertDatabaseHas('packing_list_items', ['id' => $frozen->id, 'is_repeating' => true]);
        $this->getJson("/api/lists/{$list->id}")->assertOk()->assertJsonMissingPath('data.items.0.is_repeating');
    }

    public function test_旧画面のチェック済みを削除は、前に繰り返し利用にした項目も消し、確認後に外した項目は断る(): void
    {
        $list = PackingList::factory()->create();
        $normal = PackingListGroup::factory()->for($list)->create();
        $repeat = PackingListGroup::factory()->for($list)->create(['check_mode' => 'repeat']);
        $milk = PackingListItem::factory()->for($list)->for($normal, 'group')->create(['is_checked' => true, 'is_repeating' => true]);
        $bag = PackingListItem::factory()->for($list)->for($repeat, 'group')->create(['is_checked' => true]);
        $cake = PackingListItem::factory()->for($list)->for($normal, 'group')->create(['is_checked' => true]);
        $eggs = PackingListItem::factory()->for($list)->create(['is_checked' => false]);
        $hidden = PackingListItem::factory()->for($list)->create(['is_checked' => true, 'is_hidden' => true]);
        $this->actingAsUser($list->user);
        $url = "/api/lists/{$list->id}/items/bulk-delete";

        // D-265：確認画面を出した後に外した項目・非表示の項目（D-250）が混ざれば、全体を断る
        foreach ([$eggs, $hidden] as $excluded) {
            $this->postJson($url, ['item_ids' => [$cake->id, $excluded->id], 'group_ids' => [], 'checked_only' => true])
                ->assertUnprocessable()->assertJsonValidationErrors('item_ids');
            $this->assertNotSoftDeleted($cake);
        }
        // D-264：繰り返し利用の設定はもう使わないので、前の設定の項目も対象にする
        $this->postJson($url, ['item_ids' => [$milk->id, $bag->id, $cake->id], 'group_ids' => [], 'checked_only' => true])->assertOk();
        $this->assertSoftDeleted($milk);
        $this->assertSoftDeleted($bag);
        $this->assertSoftDeleted($cake);
    }

    public function test_一般公開・公開リストのコピー・複製には前の設定を写さない(): void
    {
        $list = PackingList::factory()->create();
        PackingListItem::factory()->for($list)->create([
            'is_checked' => true, 'is_repeating' => true, 'last_checked_at' => now(),
        ]);
        $this->publish($list);
        $publicUrl = '/api/public/lists/'.$this->publicId($list);

        $this->assertDatabaseMissing('public_list_items', ['is_repeating' => true]);
        $this->getJson($publicUrl)->assertOk()
            ->assertJsonMissingPath('data.items.0.is_repeating')
            ->assertJsonMissingPath('data.items.0.is_checked')
            ->assertJsonMissingPath('data.items.0.last_checked_at');
        $copyId = $this->actingAsUser(User::factory()->create())->postJson("{$publicUrl}/copy")->assertCreated()->json('data.id');
        $this->app['auth']->forgetGuards();
        $duplicateId = $this->actingAsUser($list->user)->postJson("/api/lists/{$list->id}/duplicate", ['title' => '複製'])->assertCreated()->json('data.id');

        foreach ([$copyId, $duplicateId] as $id) {
            $this->assertDatabaseHas('packing_list_items', ['packing_list_id' => $id, 'is_repeating' => false, 'is_checked' => false]);
        }
    }

    public function test_よく使うグループに覚えた前の設定は、リストへ足すときに写さない(): void
    {
        $list = PackingList::factory()->create();
        $saved = SavedGroup::factory()->for($list->user)->create(['check_mode' => 'repeat']);
        $saved->items()->forceCreate(['name' => '牛乳', 'sort_order' => 0, 'is_repeating' => true]);

        $this->actingAsUser($list->user)->postJson("/api/lists/{$list->id}/items/bulk", [
            'saved_item_ids' => [],
            'saved_group_ids' => [$saved->id],
            'base_revision' => $list->refresh()->grouping_revision,
        ])->assertCreated()->assertJsonMissingPath('data.items.0.is_repeating');

        $this->assertDatabaseHas('packing_list_items', ['packing_list_id' => $list->id, 'name' => '牛乳', 'is_repeating' => false]);
        $this->getJson('/api/saved-groups')->assertOk()->assertJsonMissingPath('data.0.repeating_item_indexes');
    }

    public function test_旧グループの設定を項目へ移す移行は、そのまま項目の列に残す(): void
    {
        foreach (['2026_12_18_204759_move_group_repetition_to_items.php', '2026_12_19_150110_move_remaining_group_repetition_to_items.php'] as $file) {
            $list = PackingList::factory()->create();
            $group = PackingListGroup::factory()->for($list)->create(['check_mode' => 'repeat']);
            $item = PackingListItem::factory()->for($list)->for($group, 'group')->create(['is_checked' => true]);
            $normal = PackingListItem::factory()->for($list)->create();
            $saved = SavedGroup::factory()->for($list->user)->create(['check_mode' => 'repeat']);
            $saved->items()->create(['name' => '着替え', 'sort_order' => 0]);
            $this->publish($list);

            $migration = require database_path('migrations/'.$file);
            $migration->up();
            $migration->up();

            $this->assertDatabaseHas('packing_list_items', ['id' => $item->id, 'is_repeating' => true, 'is_checked' => true]);
            $this->assertDatabaseHas('packing_list_items', ['id' => $normal->id, 'is_repeating' => false]);
            $this->assertSame('normal', $group->refresh()->check_mode->value);
            $this->assertDatabaseHas('saved_group_items', ['saved_group_id' => $saved->id, 'is_repeating' => true]);
            $this->assertSame('normal', $saved->refresh()->check_mode->value);
            $this->assertDatabaseHas('public_list_items', ['public_list_id' => $this->publicId($list), 'is_repeating' => true]);
        }
    }
}
