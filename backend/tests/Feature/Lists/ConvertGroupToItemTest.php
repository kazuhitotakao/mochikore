<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Testing\TestResponse;

/**
 * API-76 グループを項目にする（D-166、V-36、D-24・D-59・D-60・D-97・D-119）。
 */
class ConvertGroupToItemTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    // 中に2件（チェック済み1件）と、削除済みの1件
    private PackingListGroup $group;

    private PackingListGroup $other;

    private PackingListItem $checked;

    private PackingListItem $unchecked;

    private PackingListItem $trashed;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 4,
            'updated_at' => now()->subDay(),
        ]);
        $this->group = PackingListGroup::factory()->for($this->list)->create([
            'name' => 'スーパー', 'sort_order' => 0, 'check_mode' => 'repeat',
        ]);
        $this->other = PackingListGroup::factory()->for($this->list)->create(['name' => '薬局', 'sort_order' => 1]);
        $this->checked = PackingListItem::factory()->for($this->list)->create([
            'name' => '冷凍食品', 'group_id' => $this->group->id, 'sort_order' => 1, 'is_checked' => true, 'memo' => '保冷バッグ',
        ]);
        $this->checked->forceFill(['last_checked_at' => now()->subDays(2), 'checked_by' => $this->user->id])->save();
        PackingListItem::factory()->for($this->list)->create(['name' => '目薬', 'group_id' => $this->other->id, 'sort_order' => 2]);
        $this->unchecked = PackingListItem::factory()->for($this->list)->create([
            'name' => 'アイス', 'group_id' => $this->group->id, 'sort_order' => 3,
        ]);
        PackingListItem::factory()->for($this->list)->create(['name' => '財布', 'sort_order' => 4]);
        PackingListItem::factory()->for($this->list)->create(['name' => '洗面用具', 'sort_order' => 5]);
        $this->trashed = PackingListItem::factory()->for($this->list)->create([
            'name' => '消した項目', 'group_id' => $this->group->id, 'sort_order' => 8,
        ]);
        $this->trashed->delete();
    }

    private function convert(?int $groupId = null, ?User $as = null, array $body = []): TestResponse
    {
        return $this->actingAsUser($as ?? $this->user)
            ->postJson('/api/groups/'.($groupId ?? $this->group->id).'/convert-to-item', $body);
    }

    private function assertUnchanged(): void
    {
        $this->assertDatabaseHas('packing_list_groups', ['id' => $this->group->id]);
        $this->assertSame($this->group->id, $this->checked->fresh()->group_id);
        $this->assertSame(1, $this->checked->fresh()->sort_order);
        $this->assertSame(5, $this->list->items()->count());
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_見出しを項目にしてグループに入っていない項目の最後に置き中の項目をその後ろへ移して201で返す(): void
    {
        $response = $this->convert()->assertCreated();

        $created = PackingListItem::where('name', 'スーパー')->sole();
        // 見出しの項目は、チェックなし・メモなしで、グループに入っていない項目の最後（削除していない項目の最大値＋1）
        $response->assertJsonPath('data.item', [
            'id' => $created->id, 'name' => 'スーパー', 'memo' => null, 'group_id' => null, 'above_group_id' => null,
            'sort_order' => 6, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null,
            // D-130・D-223：個人用のリストでは、チェックした人・項目にした人を返さない
            'checked_by' => null, 'edited_by' => null,
        ]);

        // 中の項目は元の順のまま見出しの項目の後ろへ。間の番号は保つ。チェック・日時・メモは変えない（D-60）
        $response->assertJsonCount(2, 'data.items')
            ->assertJsonPath('data.items.0.id', $this->checked->id)
            ->assertJsonPath('data.items.0.group_id', null)
            ->assertJsonPath('data.items.0.sort_order', 7)
            ->assertJsonPath('data.items.0.is_checked', true)
            ->assertJsonPath('data.items.0.memo', '保冷バッグ')
            ->assertJsonPath('data.items.1.id', $this->unchecked->id)
            ->assertJsonPath('data.items.1.sort_order', 9);
        $this->assertNotNull($this->checked->fresh()->last_checked_at);
        $this->assertSame($this->user->id, $this->checked->fresh()->checked_by);

        // グループは消え、削除済みの項目も DB（ON DELETE SET NULL）がグループの外にする
        $this->assertDatabaseMissing('packing_list_groups', ['id' => $this->group->id]);
        $this->assertNull(PackingListItem::withTrashed()->find($this->trashed->id)->group_id);
        $this->assertSoftDeleted($this->trashed);

        // D-59：構造の変更なので revision を増やし、D-24：一覧の上に戻る
        $list = $this->list->fresh();
        $this->assertSame(5, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isAfter(now()->subMinute()));

        // D-97：項目が1件増えるので、追加の回数に数える
        $this->assertSame(1, $this->itemAdditions($this->user));

        $this->getJson("/api/lists/{$this->list->id}")
            ->assertOk()
            ->assertJsonCount(1, 'data.groups')
            ->assertJsonPath('data.groups.0.name', '薬局')
            ->assertJsonPath('data.items.*.name', ['目薬', '財布', '洗面用具', 'スーパー', '冷凍食品', 'アイス']);
    }

    public function test_途中のグループも項目の最後へ移り中が空のグループは見出しの項目だけになる(): void
    {
        // 「薬局」（中は「目薬」1件）も、見出しの項目と中の項目がグループに入っていない項目の最後へ移る
        $this->convert($this->other->id)
            ->assertCreated()
            ->assertJsonPath('data.item.name', '薬局')
            ->assertJsonPath('data.item.sort_order', 6)
            ->assertJsonPath('data.items.*.name', ['目薬'])
            ->assertJsonPath('data.items.0.sort_order', 7);
        $this->assertDatabaseMissing('packing_list_groups', ['id' => $this->other->id]);
        $this->assertSame($this->group->id, $this->checked->fresh()->group_id);

        $empty = PackingListGroup::factory()->for($this->list)->create(['name' => '空', 'sort_order' => 2, 'is_checked' => true]);
        $this->convert($empty->id)
            ->assertCreated()
            ->assertJsonPath('data.item.name', '空')
            ->assertJsonPath('data.item.is_checked', false)
            ->assertJsonPath('data.items', []);
    }

    public function test_項目が2000件のリストでは422で何も変えず回数にも数えない(): void
    {
        // 削除していない項目は5件。1,995件足して2,000件にする
        $this->fillItems($this->list, 1995);

        $this->convert()
            ->assertUnprocessable()
            ->assertExactJson(['message' => '1つのリストに入れられる項目は2,000件までです。', 'code' => 'item_limit_reached']);

        $this->assertDatabaseHas('packing_list_groups', ['id' => $this->group->id]);
        $this->assertSame($this->group->id, $this->checked->fresh()->group_id);
        $this->assertSame(2000, $this->list->items()->count());
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->assertSame(0, $this->itemAdditions($this->user));

        // 1,999件なら項目にできる
        $this->list->items()->where('name', '持ち物1')->delete();
        $this->convert()->assertCreated();
        $this->assertSame(2000, $this->list->items()->count());
    }

    public function test_1時間の追加の回数を超えるときは429で何も変えない(): void
    {
        $this->useItemAdditions($this->user, 1000);

        $this->convert()
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests')
            ->assertJsonStructure(['retry_after']);

        $this->assertUnchanged();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_本文は受け取らない(): void
    {
        $this->convert(body: ['name' => '別名'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.name.0', 'この項目は送信できません。');

        $this->assertUnchanged();
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_他人のグループ・存在しないグループは同じ404で変えない(): void
    {
        $others = PackingListGroup::factory()->create(['name' => '他人']);

        foreach ([$others->id, 99999999] as $groupId) {
            $this->convert($groupId)
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }

        $this->assertDatabaseHas('packing_list_groups', ['id' => $others->id]);
        $this->assertUnchanged();
    }

    public function test_共同編集のメンバーも使え操作した本人の回数に数える(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        $this->convert(as: $member)->assertCreated()->assertJsonPath('data.item.name', 'スーパー');

        $this->assertSame(1, $this->itemAdditions($member));
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_未ログインとメール未認証では変えられない(): void
    {
        $this->postJson("/api/groups/{$this->group->id}/convert-to-item")->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();
        $group = PackingListGroup::factory()->for($list)->create(['sort_order' => 0]);

        $this->convert($group->id, $unverified)
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');

        $this->assertDatabaseHas('packing_list_groups', ['id' => $group->id]);
        $this->assertUnchanged();
    }

    public function test_項目にした後は開いたままの整理画面の古いrevisionでは上書きできない(): void
    {
        $this->convert()->assertCreated();

        // SC-09 を開いたときの revision（4）で保存しても、409 でグループは戻らない
        $this->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => 4,
            'groups' => [['key' => 'g1', 'id' => $this->other->id, 'name' => '薬局', 'check_mode' => 'normal']],
            'assignments' => $this->list->items()->pluck('id')
                ->map(fn (int $id) => ['item_id' => $id, 'group_key' => null])->all(),
        ])->assertConflict()->assertJsonPath('code', 'grouping_conflict');

        $this->assertSame(1, $this->list->groups()->count());
    }
}
