<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Testing\TestResponse;

/**
 * API-75 項目をグループにする（D-166、V-35、D-24・D-57・D-59・D-60・D-106・D-122）。
 */
class ConvertItemToGroupTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    private PackingListGroup $first;

    private PackingListGroup $second;

    // グループ「スーパー」の中・チェック済み・メモあり
    private PackingListItem $inGroup;

    // グループに入っていない項目
    private PackingListItem $ungrouped;

    // グループ「スーパー」の中で、グループにする項目の下にある項目
    private PackingListItem $below;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 4,
            'updated_at' => now()->subDay(),
        ]);
        $this->first = PackingListGroup::factory()->for($this->list)->create(['name' => 'スーパー', 'sort_order' => 0]);
        $this->second = PackingListGroup::factory()->for($this->list)->create(['name' => '薬局', 'sort_order' => 1]);
        $this->inGroup = PackingListItem::factory()->for($this->list)->create([
            'name' => '冷凍食品', 'group_id' => $this->first->id, 'sort_order' => 1, 'is_checked' => true, 'memo' => '保冷バッグ',
        ]);
        $this->below = PackingListItem::factory()->for($this->list)->create([
            'name' => 'アイス', 'group_id' => $this->first->id, 'sort_order' => 2,
        ]);
        $this->ungrouped = PackingListItem::factory()->for($this->list)->create(['name' => '洗面用具', 'sort_order' => 3]);
    }

    private function convert(?int $itemId = null, ?User $as = null, array $body = []): TestResponse
    {
        return $this->actingAsUser($as ?? $this->user)
            ->postJson('/api/items/'.($itemId ?? $this->ungrouped->id).'/convert-to-group', $body);
    }

    private function assertUnchanged(): void
    {
        $this->assertNotSoftDeleted($this->ungrouped);
        $this->assertNotSoftDeleted($this->inGroup);
        $this->assertSame(2, $this->list->groups()->count());
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    /**
     * @return list<string>
     */
    private function groupNames(): array
    {
        return $this->list->groups()->orderBy('sort_order')->pluck('name')->all();
    }

    public function test_グループに入っていない項目は名前付きグループの最後に空のグループになり201で返す(): void
    {
        $response = $this->convert()->assertCreated();

        $created = PackingListGroup::where('name', '洗面用具')->sole();
        // D-106・D-122：新しいグループのチェックは付けず、チェックの動きは「通常」
        $response->assertExactJson(['data' => [
            'group' => ['id' => $created->id, 'name' => '洗面用具', 'sort_order' => 2, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false],
        ]]);
        $this->assertFalse($created->is_checked);
        $this->assertSame(['スーパー', '薬局', '洗面用具'], $this->groupNames());

        // 項目は見出しに変わるので、項目としては残さない（一時削除）
        $this->assertSoftDeleted($this->ungrouped);
        $this->assertSame(0, PackingListItem::where('group_id', $created->id)->count());

        // ほかの項目の所属・順番・チェックは変えない
        $this->assertSame($this->first->id, $this->below->fresh()->group_id);
        $this->assertSame(2, $this->below->fresh()->sort_order);
        $this->assertTrue($this->inGroup->fresh()->is_checked);

        // D-59：構造の変更なので revision を増やし、D-24：一覧の上に戻る
        $list = $this->list->fresh();
        $this->assertSame(5, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isAfter(now()->subMinute()));
    }

    public function test_グループの中の項目はそのグループのすぐ下に空のグループになりチェックとメモは消える(): void
    {
        $this->convert($this->inGroup->id)
            ->assertCreated()
            ->assertJsonPath('data.group.name', '冷凍食品')
            ->assertJsonPath('data.group.sort_order', 1);

        // 後ろのグループは1つずつずれる
        $this->assertSame(['スーパー', '冷凍食品', '薬局'], $this->groupNames());
        $this->assertSoftDeleted($this->inGroup);

        // 下にあった項目は元のグループに残る（中へ入れるのは利用者が長押しで行う）
        $this->assertSame($this->first->id, $this->below->fresh()->group_id);

        $this->getJson("/api/lists/{$this->list->id}")
            ->assertOk()
            ->assertJsonPath('data.groups.1.name', '冷凍食品')
            ->assertJsonPath('data.groups.1.is_checked', false)
            ->assertJsonCount(2, 'data.items');
    }

    public function test_グループがないリストでは最初のグループになる(): void
    {
        $this->first->delete();
        $this->second->delete();

        $this->convert()->assertCreated()->assertJsonPath('data.group.sort_order', 0);
        $this->assertSame(['洗面用具'], $this->groupNames());
    }

    public function test_名前が予約名や同じリストのグループと同じなら422で何も変えない(): void
    {
        $this->ungrouped->update(['name' => '未分類']);
        $this->convert()
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.name.0', 'このグループ名は使用できません。');
        $this->assertUnchanged();

        $this->ungrouped->update(['name' => '薬局']);
        $this->convert()
            ->assertUnprocessable()
            ->assertJsonPath('errors.name.0', '同じ名前のグループがあります。');
        $this->assertUnchanged();
    }

    public function test_別のリストのグループと同じ名前や大文字小文字の違いは使える(): void
    {
        PackingListGroup::factory()->create(['name' => '洗面用具']);
        $this->second->update(['name' => 'ABC']);
        $this->ungrouped->update(['name' => 'abc']);

        $this->convert()->assertCreated()->assertJsonPath('data.group.name', 'abc');
    }

    public function test_グループが20個あれば422で作らず19個なら20個目を作れる(): void
    {
        foreach (range(2, 18) as $order) {
            PackingListGroup::factory()->for($this->list)->create(['name' => "グループ{$order}", 'sort_order' => $order]);
        }
        $this->convert()->assertCreated()->assertJsonPath('data.group.sort_order', 19);
        $this->assertSame(20, $this->list->groups()->count());

        $this->convert($this->below->id)
            ->assertUnprocessable()
            ->assertJsonPath('errors._form.0', 'グループは20個までです。');

        $this->assertNotSoftDeleted($this->below);
        $this->assertSame(20, $this->list->groups()->count());
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
    }

    public function test_本文は受け取らない(): void
    {
        $this->convert(body: ['name' => '別名'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.name.0', 'この項目は送信できません。');

        $this->assertUnchanged();
    }

    public function test_他人の項目・存在しない項目・削除済みの項目は同じ404で変えない(): void
    {
        $other = PackingListItem::factory()->create(['name' => '他人']);
        $deleted = PackingListItem::factory()->for($this->list)->create(['sort_order' => 4]);
        $deleted->delete();

        foreach ([$other->id, 99999999, $deleted->id] as $itemId) {
            $this->convert($itemId)
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }

        $this->assertNotSoftDeleted($other);
        $this->assertSame(0, $other->packingList->groups()->count());
        $this->assertUnchanged();
    }

    public function test_共同編集のメンバーも使える(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        $this->convert(as: $member)->assertCreated()->assertJsonPath('data.group.name', '洗面用具');
    }

    public function test_未ログインとメール未認証では変えられない(): void
    {
        $this->postJson("/api/items/{$this->ungrouped->id}/convert-to-group")->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();
        $item = PackingListItem::factory()->for($list)->create(['sort_order' => 1]);

        $this->convert($item->id, $unverified)
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');

        $this->assertNotSoftDeleted($item);
        $this->assertSame(0, $list->groups()->count());
        $this->assertUnchanged();
    }

    public function test_作った後は開いたままの整理画面の古いrevisionでは上書きできない(): void
    {
        $this->convert()->assertCreated();

        // SC-09 を開いたときの revision（4）で保存しても、409 でグループは消えない
        $this->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => 4,
            'groups' => [
                ['key' => 'g1', 'id' => $this->first->id, 'name' => 'スーパー', 'check_mode' => 'normal'],
                ['key' => 'g2', 'id' => $this->second->id, 'name' => '薬局', 'check_mode' => 'normal'],
            ],
            'assignments' => [
                ['item_id' => $this->inGroup->id, 'group_key' => 'g1'],
                ['item_id' => $this->below->id, 'group_key' => 'g1'],
            ],
        ])->assertConflict()->assertJsonPath('code', 'grouping_conflict');

        $this->assertSame(3, $this->list->groups()->count());
    }
}
