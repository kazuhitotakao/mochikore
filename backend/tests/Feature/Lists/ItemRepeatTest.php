<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use App\Services\ListChangeNotifier;

class ItemRepeatTest extends ListApiTestCase
{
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
