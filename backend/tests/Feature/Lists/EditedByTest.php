<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListMember;
use App\Models\SavedItem;
use App\Models\User;

/**
 * 共同編集のリストで、最後に追加した人・名前かメモを変えた人の表示名を返す（D-223、API-07・10・11・34・74・76）。
 */
class EditedByTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    /**
     * D-266：応答の形（表示名と、このリストの人たちの中で決まる色の番号）
     *
     * @var array{display_name: string, color: int}
     */
    private array $mother;

    /** @var array{display_name: string, color: int} */
    private array $taro;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう', 'password' => 'Password1!']);
        [$this->mother, $this->taro] = $this->memberNames($this->owner, $this->member);
        $this->list = PackingList::factory()->for($this->owner)->create();
        $this->addMember($this->member);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function addMember(User $user, ?PackingList $list = null): PackingListMember
    {
        return ($list ?? $this->list)->members()->create(['user_id' => $user->id]);
    }

    private function addItem(User $user, string $name, ?PackingList $list = null): PackingListItem
    {
        $id = $this->actingAsUser($user)
            ->postJson('/api/lists/'.($list ?? $this->list)->id.'/items', ['name' => $name])
            ->assertCreated()
            ->json('data.id');

        return PackingListItem::findOrFail($id);
    }

    /**
     * @return array<string, mixed> 持ち物の名前ごとの edited_by
     */
    private function editors(User $viewer, ?PackingList $list = null): array
    {
        $items = $this->actingAsUser($viewer)->getJson('/api/lists/'.($list ?? $this->list)->id)->assertOk()->json('data.items');

        return collect($items)->pluck('edited_by', 'name')->all();
    }

    public function test_共同編集のリストで、足した人の表示名を自分の分も返す(): void
    {
        // API-10：足した直後から、自分の表示名を出せる
        $this->actingAsUser($this->member)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '牛乳'])
            ->assertCreated()
            ->assertJsonPath('data.edited_by', $this->taro);
        $this->addItem($this->owner, '卵');
        // この仕組みの前からある持ち物は、誰が足したか分からないので返さない
        PackingListItem::factory()->for($this->list)->create(['name' => 'パン', 'sort_order' => 9]);

        $expected = [
            '牛乳' => $this->taro,
            '卵' => $this->mother,
            'パン' => null,
        ];
        $this->assertSame($expected, $this->editors($this->owner));
        $this->assertSame($expected, $this->editors($this->member));
    }

    public function test_名前・メモを変えた人に替わり、チェックと同じ値の送り直しでは変えない(): void
    {
        $milk = $this->addItem($this->member, '牛乳');

        // チェックしても、同じ名前を送り直しても、最後に追加・変えた人は変えない
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$milk->id}", ['is_checked' => true])->assertOk();
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$milk->id}", ['is_checked' => false])->assertOk();
        $this->actingAsUser($this->owner)
            ->patchJson("/api/items/{$milk->id}", ['name' => '牛乳'])
            ->assertOk()
            ->assertJsonPath('data.edited_by', $this->taro);
        $this->assertSame($this->member->id, $milk->fresh()->edited_by);

        // メモを変えた人に替わる。応答にも返し、変えた直後から表示名を出せる
        $this->actingAsUser($this->owner)
            ->patchJson("/api/items/{$milk->id}", ['memo' => '1本'])
            ->assertOk()
            ->assertJsonPath('data.edited_by', $this->mother);

        // 名前を変えた人に替わる
        $this->actingAsUser($this->member)->patchJson("/api/items/{$milk->id}", ['name' => '低脂肪乳'])->assertOk();
        $this->assertSame(['低脂肪乳' => $this->taro], $this->editors($this->owner));
    }

    public function test_並べ替え・グループへの移動では変えない(): void
    {
        $milk = $this->addItem($this->member, '牛乳');
        $egg = $this->addItem($this->member, '卵');
        $group = PackingListGroup::factory()->for($this->list)->create(['name' => '冷蔵庫']);

        $this->actingAsUser($this->owner)
            ->patchJson("/api/lists/{$this->list->id}/items/order", [
                'item_ids' => [$egg->id, $milk->id],
                'move' => ['item_id' => $milk->id, 'group_id' => $group->id],
            ])
            ->assertNoContent();

        $this->assertSame($group->id, $milk->fresh()->group_id);
        $this->assertSame($this->member->id, $milk->fresh()->edited_by);
        $this->assertSame($this->member->id, $egg->fresh()->edited_by);
    }

    public function test_まとめて足した項目・グループを項目にしたものも、足した本人にして返す(): void
    {
        // API-74：貼り付けてまとめて追加
        $this->actingAsUser($this->member)
            ->postJson("/api/lists/{$this->list->id}/items/paste", [
                'items' => [['name' => '牛乳', 'is_checked' => false]],
                'groups' => [['name' => '洗面', 'items' => [['name' => '歯ブラシ', 'is_checked' => true]]]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.*.edited_by', [$this->taro, $this->taro])
            // D-130：チェック済みで足した項目は、チェックした人も返す
            ->assertJsonPath('data.items.1.checked_by', $this->taro);

        // API-34：よく使う項目から
        $saved = SavedItem::factory()->for($this->owner)->create(['name' => '卵', 'category_id' => $this->list->category_id]);
        $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/items/bulk", [
                'saved_item_ids' => [$saved->id],
                'base_revision' => $this->list->fresh()->grouping_revision,
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.0.edited_by', $this->mother);

        // API-30：項目を整理で足した項目（D-183）
        $grouping = $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}/grouping")->assertOk()->json('data');
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => $grouping['grouping_revision'],
            'groups' => collect($grouping['groups'])->map(fn (array $group) => [
                'key' => 'g'.$group['id'],
                'id' => $group['id'],
                'name' => $group['name'],
                'check_mode' => $group['check_mode'],
            ])->all(),
            'assignments' => collect($grouping['items'])->map(fn (array $item) => [
                'item_id' => $item['id'],
                'group_key' => $item['group_id'] === null ? null : 'g'.$item['group_id'],
            ])->all(),
            'new_items' => [['key' => 'n1', 'name' => '傘', 'group_key' => null]],
            'item_ids' => [...collect($grouping['items'])->pluck('id')->all(), 'n1'],
        ])->assertOk();

        // API-76：グループを項目にした人。中の項目は変えない
        $towel = $this->addItem($this->owner, 'タオル');
        $bag = PackingListGroup::factory()->for($this->list)->create(['name' => 'かばん']);
        $towel->forceFill(['group_id' => $bag->id])->save();
        $this->actingAsUser($this->member)
            ->postJson("/api/groups/{$bag->id}/convert-to-item")
            ->assertCreated()
            ->assertJsonPath('data.item.edited_by', $this->taro);

        // 並びは問わず、名前ごとに比べる
        $this->assertEquals([
            '牛乳' => $this->taro,
            '歯ブラシ' => $this->taro,
            '卵' => $this->mother,
            '傘' => $this->taro,
            'かばん' => $this->taro,
            'タオル' => $this->mother,
        ], $this->editors($this->owner));
    }

    public function test_複製・コピー・移した項目は、写した・移した本人にする(): void
    {
        $this->addItem($this->member, '牛乳');

        // API-50：複製した人（元の項目の人は写さない）
        $copyId = $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '来週の買い物'])
            ->assertCreated()
            ->json('data.id');
        $this->assertSame([$this->owner->id], PackingListItem::where('packing_list_id', $copyId)->pluck('edited_by')->all());

        // ほかのリストからコピー・移した項目は、移し先では写した・移した本人が足したことにする
        $source = PackingList::factory()->for($this->member)->create();
        $copied = PackingListItem::factory()->for($source)->create(['name' => '卵', 'sort_order' => 1]);
        $moved = PackingListItem::factory()->for($source)->create(['name' => 'パン', 'sort_order' => 2]);
        $copied->forceFill(['edited_by' => $this->owner->id])->save();
        $moved->forceFill(['edited_by' => $this->owner->id])->save();
        $this->actingAsUser($this->member)
            ->postJson("/api/lists/{$source->id}/items/copy", ['item_ids' => [$copied->id], 'destination_list_id' => $this->list->id])
            ->assertCreated();
        $this->actingAsUser($this->member)
            ->postJson("/api/lists/{$source->id}/items/move", ['item_ids' => [$moved->id], 'destination_list_id' => $this->list->id])
            ->assertOk();

        $editors = $this->editors($this->owner);
        $this->assertSame($this->taro, $editors['卵']);
        $this->assertSame($this->taro, $editors['パン']);
        // コピー元の項目は変えない
        $this->assertSame($this->owner->id, $copied->fresh()->edited_by);
    }

    public function test_個人用のリストと、今のメンバーでない人の分には返さない(): void
    {
        // メンバーのいないリストでは、自分が足した分も返さない
        $personal = PackingList::factory()->for($this->owner)->create();
        $this->actingAsUser($this->owner)
            ->postJson("/api/lists/{$personal->id}/items", ['name' => 'パン'])
            ->assertCreated()
            ->assertJsonPath('data.edited_by', null);
        $this->assertSame(['パン' => null], $this->editors($this->owner, $personal));
        $this->assertSame($this->owner->id, PackingListItem::where('name', 'パン')->sole()->edited_by);

        // 外されたメンバーが足した分は、ほかのメンバーが残っていても返さない
        $other = User::factory()->create(['display_name' => 'はなこ']);
        $this->addMember($other);
        $this->addItem($this->member, '牛乳');
        $membership = $this->list->members()->where('user_id', $this->member->id)->firstOrFail();
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$membership->id}")->assertNoContent();

        $this->assertNull($this->editors($this->owner)['牛乳']);
        $this->assertNull($this->editors($other)['牛乳']);
    }

    public function test_足した人が退会しても、項目は残る(): void
    {
        $milk = $this->addItem($this->member, '牛乳');

        $this->actingAsUser($this->member)->deleteJson('/api/me', ['password' => 'Password1!'])->assertNoContent();

        $this->assertModelExists($milk);
        $this->assertNull($milk->fresh()->edited_by);
    }

    public function test_公開リスト・限定公開のリンクには返さない(): void
    {
        // 公開・限定公開は共同編集と同時に使えないので、所有者が足した個人用のリストで確かめる
        $public = PackingList::factory()->for($this->owner)->create(['share_token' => str_repeat('a', 32)]);
        $this->addItem($this->owner, '牛乳', $public);
        $this->publish($public);

        $this->getJson("/api/public/lists/{$this->publicId($public)}")->assertOk()->assertJsonMissingPath('data.items.0.edited_by');
        $this->getJson('/api/shared/lists/'.str_repeat('a', 32))->assertOk()->assertJsonMissingPath('data.items.0.edited_by');
    }
}
