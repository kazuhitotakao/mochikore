<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListMember;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Facades\DB;

/**
 * D-236：共同編集のリストの「自分だけ」のグループ。ほかのメンバーには、グループ・中の項目・メモがあることも見せない。
 */
class PrivateGroupTest extends ListApiTestCase
{
    private User $owner;

    private User $member;

    private PackingList $list;

    private PackingListMember $membership;

    private PackingListGroup $shared;

    private PackingListGroup $secret;

    private PackingListItem $milk;

    private PackingListItem $bread;

    private PackingListItem $medicine;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['display_name' => 'おかあさん']);
        $this->member = User::factory()->create(['display_name' => 'たろう']);
        $this->list = PackingList::factory()->for($this->owner)->create([
            'title' => '週末の買い物',
            'grouping_revision' => 4,
            'updated_at' => now()->subDay(),
        ]);
        $this->membership = $this->list->members()->create(['user_id' => $this->member->id]);

        // 並び：みんなの（共有）→ わたしの（たろうだけ）。未分類にパン
        $this->shared = PackingListGroup::factory()->for($this->list)->create(['name' => 'スーパー', 'sort_order' => 0]);
        $this->secret = $this->privateGroup($this->member, '薬局', 1);
        $this->milk = $this->item('牛乳', 1, $this->shared);
        $this->medicine = $this->item('目薬', 2, $this->secret, ['memo' => '人に見せない']);
        $this->bread = $this->item('パン', 3);
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    public function test_本人のグループへの挿入は本人にだけ保存し、ほかのメンバーへ知らせない(): void
    {
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldNotReceive('notify'));
        $before = $this->list->updated_at;
        $body = [
            'name' => '自分用の追加',
            'insert_after' => ['group_id' => $this->secret->id, 'item_id' => $this->medicine->id],
        ];
        $url = "/api/lists/{$this->list->id}/items";

        $this->actingAsUser($this->owner)->postJson($url, $body)
            ->assertUnprocessable()->assertJsonValidationErrors('insert_after');
        $this->actingAsUser($this->member)->postJson($url, $body)
            ->assertCreated()->assertJsonPath('data.group_id', $this->secret->id);

        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->assertEquals($before, $this->list->fresh()->updated_at);
        $this->assertDatabaseHas('packing_list_private_revisions', [
            'packing_list_id' => $this->list->id, 'user_id' => $this->member->id, 'revision' => 1,
        ]);
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertOk()->assertJsonMissing(['name' => '自分用の追加']);
    }

    private function privateGroup(User $user, string $name, int $sortOrder, ?PackingList $list = null): PackingListGroup
    {
        $group = PackingListGroup::factory()->for($list ?? $this->list)->make(['name' => $name, 'sort_order' => $sortOrder]);
        $group->private_user_id = $user->id;
        $group->save();

        return $group;
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function item(string $name, int $sortOrder, ?PackingListGroup $group = null, array $attributes = []): PackingListItem
    {
        $item = PackingListItem::factory()->for($this->list)->make(['name' => $name, 'sort_order' => $sortOrder, ...$attributes]);
        $item->group_id = $group?->id;
        $item->save();

        return $item;
    }

    private function revisionOf(User $user): int
    {
        return $this->actingAsUser($user)->getJson("/api/lists/{$this->list->id}/grouping")->json('data.grouping_revision');
    }

    private function assertSharedUnchanged(): void
    {
        $fresh = $this->list->fresh();
        $this->assertSame(4, $fresh->grouping_revision);
        $this->assertTrue($fresh->updated_at->equalTo($this->list->updated_at));
    }

    private function assertSharedChanged(): void
    {
        $fresh = $this->list->fresh();
        $this->assertSame(5, $fresh->grouping_revision);
        $this->assertTrue($fresh->updated_at->greaterThan($this->list->updated_at));
    }

    /**
     * @return array<string, mixed>
     */
    private function groupingBody(User $user, array $groups, array $assignments, array $extra = []): array
    {
        return [
            'base_revision' => $this->revisionOf($user),
            'groups' => $groups,
            'assignments' => $assignments,
            ...$extra,
        ];
    }

    public function test_内容と整理用の状態は、本人の自分だけのグループだけを返す(): void
    {
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.groups', [[
                'id' => $this->shared->id, 'name' => 'スーパー', 'sort_order' => 0, 'is_checked' => false,
                'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false,
            ]])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン'])
            ->assertDontSee('人に見せない');

        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}")->assertOk()
            ->assertJsonPath('data.groups.*.name', ['スーパー', '薬局'])
            ->assertJsonPath('data.groups.*.is_private', [false, true])
            ->assertJsonPath('data.items.*.name', ['牛乳', '目薬', 'パン'])
            ->assertJsonPath('data.items.1.memo', '人に見せない');

        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}/grouping")->assertOk()
            ->assertJsonPath('data.is_collaborative', true)
            ->assertJsonPath('data.groups.*.name', ['スーパー'])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン']);
        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}/grouping")->assertOk()
            ->assertJsonPath('data.groups.*.is_private', [false, true])
            ->assertJsonPath('data.items.*.name', ['牛乳', '目薬', 'パン']);
    }

    public function test_一覧の件数は、見える項目だけを数える(): void
    {
        $this->medicine->update(['is_checked' => true]);

        $this->actingAsUser($this->owner)->getJson('/api/lists')->assertOk()
            ->assertJsonPath('data.0.items_count', 2)
            ->assertJsonPath('data.0.unchecked_items_count', 2);
        $this->actingAsUser($this->member)->getJson('/api/lists')->assertOk()
            ->assertJsonPath('data.0.items_count', 3)
            ->assertJsonPath('data.0.unchecked_items_count', 2);
    }

    public function test_ほかのメンバーの自分だけのグループと項目は、存在しないものと同じ404にする(): void
    {
        $this->actingAsUser($this->owner);
        $this->patchJson("/api/groups/{$this->secret->id}", ['name' => '見えた'])->assertNotFound();
        $this->patchJson("/api/groups/{$this->secret->id}/check", ['is_checked' => true])->assertNotFound();
        $this->postJson("/api/groups/{$this->secret->id}/convert-to-item")->assertNotFound();
        $this->patchJson("/api/items/{$this->medicine->id}", ['name' => '見えた'])->assertNotFound();
        $this->deleteJson("/api/items/{$this->medicine->id}")->assertNotFound();
        $this->postJson("/api/items/{$this->medicine->id}/convert-to-group")->assertNotFound();
        $this->medicine->delete();
        $this->postJson("/api/items/{$this->medicine->id}/restore")->assertNotFound();

        // まとめてチェック・まとめて削除・並べ替えでも、見えない番号は見えない番号と同じに断る
        $this->patchJson("/api/lists/{$this->list->id}/items/checks", ['item_ids' => [$this->milk->id, $this->medicine->id], 'is_checked' => true])
            ->assertUnprocessable();
        $this->postJson("/api/lists/{$this->list->id}/items/bulk-delete", ['item_ids' => [], 'group_ids' => [$this->secret->id]])
            ->assertUnprocessable();
        $this->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->milk->id, $this->bread->id],
            'move' => ['item_id' => $this->milk->id, 'group_id' => $this->secret->id],
        ])->assertUnprocessable();

        $this->assertSame('薬局', $this->secret->fresh()->name);
        $this->assertTrue($this->medicine->fresh()->trashed());
        $this->assertSharedUnchanged();
    }

    public function test_見出しから新しく自分だけにはできず、今ある自分だけのグループはみんなで共有に戻せる(): void
    {
        // D-282：メンバーも所有者も、みんなで共有のグループを自分だけにできない
        foreach ([$this->member, $this->owner] as $user) {
            $this->actingAsUser($user)->patchJson("/api/groups/{$this->shared->id}", ['is_private' => true])->assertUnprocessable()
                ->assertJsonPath('errors', ['is_private' => ['「自分だけ」は選べなくなりました。']]);
        }
        $this->assertNull($this->shared->fresh()->private_user_id);
        $this->assertSharedUnchanged();
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン']);

        // 自分だけのままの送り直し・名前だけの変更は、今までどおり通す
        $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->secret->id}", ['is_private' => true])->assertOk()
            ->assertJsonPath('data.is_private', true);
        $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->secret->id}", ['name' => 'ドラッグストア', 'is_private' => true])->assertOk()
            ->assertJsonPath('data.is_private', true);
        $this->assertSharedUnchanged();

        // みんなで共有に戻すと、ほかのメンバーにも見える
        $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->secret->id}", ['is_private' => false])->assertOk()
            ->assertExactJson(['data' => [
                'id' => $this->secret->id, 'name' => 'ドラッグストア', 'sort_order' => 1, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false,
            ]]);
        // ほかのメンバーから見える所が変わったので、みんなの版と更新日時を進める（D-24・D-59）
        $this->assertSharedChanged();
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.items.*.name', ['牛乳', '目薬', 'パン']);

        // 戻した後は、もう自分だけにできない
        $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->secret->id}", ['is_private' => true])->assertUnprocessable()
            ->assertJsonPath('errors', ['is_private' => ['「自分だけ」は選べなくなりました。']]);
    }

    public function test_自分だけのグループの中だけの変更は、みんなの版と更新日時を変えず本人の版だけを進める(): void
    {
        $ownerRevision = $this->revisionOf($this->owner);
        $memberRevision = $this->revisionOf($this->member);
        $this->assertSame(4, $ownerRevision);

        $this->actingAsUser($this->member);
        $this->patchJson("/api/groups/{$this->secret->id}", ['name' => 'くすり', 'check_mode' => 'repeat'])->assertOk();
        $this->patchJson("/api/items/{$this->medicine->id}", ['name' => '目薬（夜）', 'memo' => '寝る前'])->assertOk();
        $this->postJson("/api/lists/{$this->list->id}/items/paste", [
            'items' => [],
            'groups' => [['name' => 'くすり', 'items' => [['name' => '湿布', 'is_checked' => false]]]],
        ])->assertCreated()->assertJsonPath('data.groups', []);

        $this->assertSharedUnchanged();
        $this->assertSame($ownerRevision, $this->revisionOf($this->owner));
        $this->assertSame($memberRevision + 2, $this->revisionOf($this->member));

        // ほかのメンバーが同じ版で保存・一括追加しても、ぶつからない（409 にしない）
        $this->actingAsUser($this->owner)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => $ownerRevision,
            'groups' => [['key' => 'g1', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal']],
            'assignments' => [
                ['item_id' => $this->milk->id, 'group_key' => null],
                ['item_id' => $this->bread->id, 'group_key' => 'g1'],
            ],
        ])->assertOk()->assertJsonPath('data.items.*.name', ['牛乳', 'パン']);
        $this->assertSame('くすり', $this->secret->fresh()->name);
        $this->assertSame(['目薬（夜）', '湿布'], PackingListItem::where('group_id', $this->secret->id)->orderBy('sort_order')->pluck('name')->all());

        // 本人の古い版では保存しない
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => $memberRevision,
            'groups' => [],
            'assignments' => [],
        ])->assertConflict();
    }

    public function test_グループ整理で新しく自分だけにはできず、名前はみんなで共有どうし・自分だけどうしで比べる(): void
    {
        $vitamin = $this->privateGroup($this->member, 'ビタミン', 2);
        $assignments = [
            ['item_id' => $this->milk->id, 'group_key' => 'g1'],
            ['item_id' => $this->medicine->id, 'group_key' => 'g2'],
            ['item_id' => $this->bread->id, 'group_key' => null],
        ];
        $groups = [
            ['key' => 'g1', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal', 'is_private' => false],
            ['key' => 'g2', 'id' => $this->secret->id, 'name' => '薬局', 'check_mode' => 'normal', 'is_private' => true],
            ['key' => 'g3', 'id' => $vitamin->id, 'name' => 'ビタミン', 'check_mode' => 'normal'],
        ];
        $send = fn (array $groups, array $assignments) => $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->member, $groups, $assignments));

        // D-282：新しいグループも、今あるみんなで共有のグループも、自分だけにできない
        $send([...$groups, ['key' => 'g4', 'id' => null, 'name' => '新しい', 'check_mode' => 'normal', 'is_private' => true]], $assignments)
            ->assertUnprocessable()->assertJsonPath('errors', ['groups.3.is_private' => ['「自分だけ」は選べなくなりました。']]);
        $send([['is_private' => true] + $groups[0], $groups[1], $groups[2]], $assignments)
            ->assertUnprocessable()->assertJsonPath('errors', ['groups.0.is_private' => ['「自分だけ」は選べなくなりました。']]);
        $this->assertSame(3, $this->list->groups()->count());
        $this->assertNull($this->shared->fresh()->private_user_id);
        $this->assertSharedUnchanged();

        // 自分だけと同じ名前のみんなで共有のグループは作れる。今ある自分だけは、省いても自分だけのまま
        $response = $send([...$groups, ['key' => 'g4', 'id' => null, 'name' => '薬局', 'check_mode' => 'normal']], $assignments)->assertOk()
            ->assertJsonPath('data.groups.*.name', ['スーパー', '薬局', 'ビタミン', '薬局'])
            ->assertJsonPath('data.groups.*.is_private', [false, true, true, false]);
        $this->assertNull(PackingListGroup::find($response->json('data.group_key_map.g4'))->private_user_id);
        $this->assertSharedChanged();

        // 自分だけどうしの同じ名前は断る
        $groups[2]['name'] = '薬局';
        $send($groups, $assignments)->assertUnprocessable()
            ->assertJsonPath('errors', ['groups.2.name' => ['同じ名前のグループがあります。']]);
    }

    public function test_グループ整理でも、みんなで共有の項目は自分だけのグループへ移せない(): void
    {
        $vitamin = $this->privateGroup($this->member, 'ビタミン', 2);
        $groups = [
            ['key' => 'g1', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal'],
            ['key' => 'g2', 'id' => $this->secret->id, 'name' => '薬局', 'check_mode' => 'normal'],
            ['key' => 'g3', 'id' => $vitamin->id, 'name' => 'ビタミン', 'check_mode' => 'normal'],
        ];
        $send = fn (array $assignments, array $extra = []) => $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->member, $groups, $assignments, $extra));

        // D-282：グループの中の項目（牛乳）も、グループに入っていない項目（パン）も、自分だけのグループへは移せない
        $send([
            ['item_id' => $this->milk->id, 'group_key' => 'g2'],
            ['item_id' => $this->medicine->id, 'group_key' => 'g2'],
            ['item_id' => $this->bread->id, 'group_key' => null],
        ])->assertUnprocessable()->assertJsonPath('errors', ['assignments.0.group_key' => ['みんなで共有の項目は、「自分だけ」のグループへ移せません。']]);
        $send([
            ['item_id' => $this->milk->id, 'group_key' => 'g1'],
            ['item_id' => $this->medicine->id, 'group_key' => 'g2'],
            ['item_id' => $this->bread->id, 'group_key' => 'g3'],
        ])->assertUnprocessable()->assertJsonPath('errors', ['assignments.2.group_key' => ['みんなで共有の項目は、「自分だけ」のグループへ移せません。']]);
        $this->assertSame($this->shared->id, $this->milk->fresh()->group_id);
        $this->assertNull($this->bread->fresh()->group_id);
        $this->assertSharedUnchanged();
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertJsonPath('data.items.*.name', ['牛乳', 'パン']);

        // 自分だけどうしの移動と、同じ保存で足す項目は今までどおり。本人の版だけを進める
        $send([
            ['item_id' => $this->milk->id, 'group_key' => 'g1'],
            ['item_id' => $this->medicine->id, 'group_key' => 'g3'],
            ['item_id' => $this->bread->id, 'group_key' => null],
        ], [
            'new_items' => [['key' => 'n1', 'name' => '湿布', 'group_key' => 'g2']],
            'item_ids' => [$this->milk->id, 'n1', $this->medicine->id, $this->bread->id],
        ])->assertOk();
        $this->assertSame($vitamin->id, $this->medicine->fresh()->group_id);
        $this->assertSame($this->secret->id, $this->list->items()->where('name', '湿布')->value('group_id'));
        $this->assertSharedUnchanged();

        // 自分だけからみんなで共有へは移せる
        $send([
            ['item_id' => $this->milk->id, 'group_key' => 'g1'],
            ['item_id' => $this->medicine->id, 'group_key' => 'g1'],
            ['item_id' => $this->bread->id, 'group_key' => null],
            ['item_id' => $this->list->items()->where('name', '湿布')->value('id'), 'group_key' => 'g2'],
        ])->assertOk();
        $this->assertSame($this->shared->id, $this->medicine->fresh()->group_id);
        $this->assertSharedChanged();
    }

    public function test_共同編集が終わった後も、今ある自分だけのグループは残せ、みんなで共有に戻せる(): void
    {
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$this->membership->id}")->assertNoContent();
        $mine = $this->privateGroup($this->owner, '自分用', 2);

        // 今ある自分だけのグループは、is_private を省いても自分だけのまま。みんなで共有には戻せる
        $groups = [
            ['key' => 'g1', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal'],
            ['key' => 'g2', 'id' => $mine->id, 'name' => '自分用', 'check_mode' => 'normal'],
        ];
        $assignments = [['item_id' => $this->milk->id, 'group_key' => 'g1'], ['item_id' => $this->bread->id, 'group_key' => null]];
        $this->actingAsUser($this->owner)->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->owner, $groups, $assignments))
            ->assertOk()->assertJsonPath('data.groups.*.is_private', [false, true]);
        $this->actingAsUser($this->owner)->patchJson("/api/groups/{$mine->id}", ['is_private' => false])->assertOk()
            ->assertJsonPath('data.is_private', false);
    }

    public function test_共有の設定は真偽値だけを受け取る(): void
    {
        foreach ([null, 1, 'true', []] as $value) {
            $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->shared->id}", ['is_private' => $value])->assertUnprocessable()
                ->assertJsonPath('errors', ['is_private' => ['共有の設定を選び直してください。']]);
        }
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->member, [
            ['key' => 'g1', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal', 'is_private' => 'false'],
        ], []))->assertUnprocessable()->assertJsonPath('errors', ['groups.0.is_private' => ['共有の設定を選び直してください。']]);
        $this->assertNull($this->shared->fresh()->private_user_id);
    }

    public function test_ほかのメンバーのグループ整理は、見えない自分だけのグループを消さず、前の共有グループの後ろに残す(): void
    {
        $later = PackingListGroup::factory()->for($this->list)->create(['name' => '本屋', 'sort_order' => 2]);

        // 所有者がスーパーと本屋を入れ替え、未分類のパンを本屋へ入れる
        $this->actingAsUser($this->owner)->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->owner, [
            ['key' => 'b', 'id' => $later->id, 'name' => '本屋', 'check_mode' => 'normal'],
            ['key' => 's', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal'],
        ], [
            ['item_id' => $this->milk->id, 'group_key' => 's'],
            ['item_id' => $this->bread->id, 'group_key' => 'b'],
        ], ['item_ids' => [$this->bread->id, $this->milk->id]]))->assertOk();

        $this->assertModelExists($this->secret);
        $this->assertSame($this->secret->id, $this->medicine->fresh()->group_id);
        // たろうから見ると、薬局はスーパーのすぐ後ろのまま
        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.groups.*.name', ['本屋', 'スーパー', '薬局'])
            ->assertJsonPath('data.items.*.name', ['パン', '牛乳', '目薬']);

        // SC-07 での見出しの並べ替え（API-36）も同じ
        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/groups/order", ['group_ids' => [$this->shared->id, $later->id]])
            ->assertNoContent();
        $this->actingAsUser($this->member)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.groups.*.name', ['スーパー', '薬局', '本屋']);
    }

    public function test_自分だけのグループを消すと、中に残った項目も未分類へ移さずに完全に消す(): void
    {
        $trashed = $this->item('包帯', 4, $this->secret);
        $trashed->delete();

        // グループ整理（API-30）：目薬は下書きで消し、包帯は前に一時削除した分
        $this->actingAsUser($this->member)->putJson("/api/lists/{$this->list->id}/grouping", $this->groupingBody($this->member, [
            ['key' => 's', 'id' => $this->shared->id, 'name' => 'スーパー', 'check_mode' => 'normal', 'is_private' => false],
        ], [
            ['item_id' => $this->milk->id, 'group_key' => 's'],
            ['item_id' => $this->bread->id, 'group_key' => null],
        ], ['deleted_item_ids' => [$this->medicine->id]]))->assertOk();

        $this->assertModelMissing($this->secret);
        $this->assertNull(PackingListItem::withTrashed()->find($this->medicine->id));
        $this->assertNull(PackingListItem::withTrashed()->find($trashed->id));
        // ほかのメンバーには見えていなかったので、みんなの版と更新日時は変えない
        $this->assertSharedUnchanged();
    }

    public function test_まとめて削除で自分だけのグループを消すと、見えていなかった項目も完全に消す(): void
    {
        $unseen = $this->item('ばんそうこう', 4, $this->secret);

        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/items/bulk-delete", [
            'item_ids' => [$this->medicine->id],
            'group_ids' => [$this->secret->id],
        ])->assertOk();

        $this->assertModelMissing($this->secret);
        $this->assertNull(PackingListItem::withTrashed()->find($this->medicine->id));
        $this->assertNull(PackingListItem::withTrashed()->find($unseen->id));
        $this->assertSharedUnchanged();
    }

    public function test_自分だけからみんなで共有へは項目を動かせ、逆は動かせず、見えない項目は並べ替えに入れない(): void
    {
        // 所有者は見える項目だけで並べ替えられる
        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->bread->id, $this->milk->id],
        ])->assertNoContent();
        $this->assertSame($this->secret->id, $this->medicine->fresh()->group_id);
        $this->assertSharedChanged();

        // D-282：たろうは、グループに入っていない項目（パン）も、みんなで共有のグループの項目（牛乳）も、自分だけのグループへ動かせない
        foreach ([$this->bread, $this->milk] as $item) {
            $this->actingAsUser($this->member)->patchJson("/api/lists/{$this->list->id}/items/order", [
                'item_ids' => [$this->bread->id, $this->milk->id, $this->medicine->id],
                'move' => ['item_id' => $item->id, 'group_id' => $this->secret->id],
            ])->assertUnprocessable()->assertJsonPath('errors', ['move' => ['みんなで共有の項目は、「自分だけ」のグループへ移せません。']]);
        }
        $this->assertNull($this->bread->fresh()->group_id);
        $this->assertSame($this->shared->id, $this->milk->fresh()->group_id);
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertJsonPath('data.items.*.name', ['パン', '牛乳']);

        // 自分だけのグループの中だけの並べ替え・自分だけどうしの移動は、本人の版だけを進める
        $plaster = $this->item('湿布', 4, $this->secret);
        $vitamin = $this->privateGroup($this->member, 'ビタミン', 2);
        $before = $this->revisionOf($this->member);
        $this->actingAsUser($this->member)->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->bread->id, $this->milk->id, $plaster->id, $this->medicine->id],
        ])->assertNoContent();
        $this->actingAsUser($this->member)->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->bread->id, $this->milk->id, $plaster->id, $this->medicine->id],
            'move' => ['item_id' => $plaster->id, 'group_id' => $vitamin->id],
        ])->assertNoContent();
        $this->assertSame($vitamin->id, $plaster->fresh()->group_id);
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
        $this->assertSame($before + 2, $this->revisionOf($this->member));

        // 自分だけからみんなで共有へ動かすと、ほかのメンバーにも見える
        $this->actingAsUser($this->member)->patchJson("/api/lists/{$this->list->id}/items/order", [
            'item_ids' => [$this->bread->id, $this->milk->id, $this->medicine->id, $plaster->id],
            'move' => ['item_id' => $this->medicine->id, 'group_id' => $this->shared->id],
        ])->assertNoContent();
        $this->assertSame(6, $this->list->fresh()->grouping_revision);
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertJsonPath('data.items.*.name', ['パン', '牛乳', '目薬']);
    }

    public function test_チェックを全部外すのは、見える項目とグループだけ(): void
    {
        $this->milk->update(['is_checked' => true]);
        $this->medicine->update(['is_checked' => true]);

        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/reset-checks")->assertNoContent();

        $this->assertFalse($this->milk->fresh()->is_checked);
        $this->assertTrue($this->medicine->fresh()->is_checked);
    }

    public function test_自分だけの項目からグループを作ると自分だけになり、自分だけのグループは項目にできない(): void
    {
        $this->actingAsUser($this->member)->postJson("/api/items/{$this->medicine->id}/convert-to-group")->assertCreated()
            ->assertJsonPath('data.group.name', '目薬')
            ->assertJsonPath('data.group.is_private', true)
            ->assertJsonPath('data.group.sort_order', 2);
        $this->assertSharedUnchanged();

        $this->actingAsUser($this->member)->postJson("/api/groups/{$this->secret->id}/convert-to-item")->assertUnprocessable()
            ->assertJsonPath('errors', ['_form' => ['「自分だけ」のグループは項目にできません。']]);
        $this->assertModelExists($this->secret);
    }

    public function test_抜けた・外された人の自分だけのグループは、中の項目ごと消す(): void
    {
        $other = User::factory()->create();
        $otherMembership = $this->list->members()->create(['user_id' => $other->id]);
        $othersGroup = $this->privateGroup($other, 'じぶん用', 2);
        $othersItem = $this->item('手帳', 4, $othersGroup);

        // D-260：自分で抜けたときは、元に戻せる間は残し、次の日の0時の整理で消す
        $this->actingAsUser($this->member)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();
        $this->assertModelExists($this->secret);
        $this->purgeTrash();
        $this->assertModelMissing($this->secret);
        $this->assertNull(PackingListItem::withTrashed()->find($this->medicine->id));

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$otherMembership->id}")->assertNoContent();
        $this->assertModelMissing($othersGroup);
        $this->assertNull(PackingListItem::withTrashed()->find($othersItem->id));

        // 共有の内容と版・更新日時はそのまま
        $this->assertSame(['牛乳', 'パン'], $this->list->items()->orderBy('sort_order')->pluck('name')->all());
        $this->assertSharedUnchanged();
    }

    public function test_退会した人の自分だけの項目は、未分類へ移さずに消す(): void
    {
        $this->actingAsUser($this->member)->deleteJson('/api/me', ['password' => 'password'])->assertNoContent();

        $this->assertModelMissing($this->secret);
        $this->assertNull(PackingListItem::withTrashed()->find($this->medicine->id));
        $this->assertSame(['牛乳', 'パン'], $this->list->items()->orderBy('sort_order')->pluck('name')->all());
    }

    public function test_複製では自分の自分だけのグループを普通のグループとして写し、ほかの人の分は写さない(): void
    {
        $mine = $this->privateGroup($this->owner, '自分用', 2);
        $this->item('へそくり', 4, $mine);

        $copyId = $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => 'たろうの'])
            ->assertCreated()->json('data.id');
        $this->actingAsUser($this->member)->getJson("/api/lists/{$copyId}")
            ->assertJsonPath('data.groups.*.name', ['スーパー', '薬局'])
            ->assertJsonPath('data.groups.*.is_private', [false, false])
            ->assertJsonPath('data.items.*.name', ['牛乳', '目薬', 'パン']);

        $copyId = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/duplicate", ['title' => '母の'])
            ->assertCreated()->json('data.id');
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$copyId}")
            ->assertJsonPath('data.groups.*.name', ['スーパー', '自分用'])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン', 'へそくり']);
    }

    public function test_一般公開・限定公開とそのコピー・取り込みには、自分だけのグループを入れない(): void
    {
        // 共同編集を終えた所有者のリストに、所有者の自分だけのグループが残っている
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$this->membership->id}")->assertNoContent();
        $mine = $this->privateGroup($this->owner, '自分用', 2);
        $secretItem = $this->item('へそくり', 4, $mine);

        $publicId = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/public-content")->assertCreated()->json('data.id');
        $this->getJson("/api/public/lists/{$publicId}")->assertOk()
            ->assertJsonPath('data.groups.*.name', ['スーパー'])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン'])
            ->assertDontSee('へそくり');

        $token = $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/share-link")->assertOk()->json('data.share_token');
        $this->getJson("/api/shared/lists/{$token}")->assertOk()
            ->assertJsonPath('data.groups.*.name', ['スーパー'])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン']);

        $viewer = User::factory()->create();
        $copyId = $this->actingAsUser($viewer)->postJson("/api/shared/lists/{$token}/copy")->assertCreated()->json('data.id');
        $this->assertSame(['牛乳', 'パン'], PackingList::find($copyId)->items()->orderBy('sort_order')->pluck('name')->all());
        $this->actingAsUser($viewer)->postJson("/api/shared/lists/{$token}/items/import", [
            'item_ids' => [$secretItem->id],
            'destination_list_id' => $copyId,
        ])->assertUnprocessable()->assertJsonValidationErrors('item_ids');
    }

    public function test_公開するには、自分だけのグループのほかに項目が要る(): void
    {
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$this->membership->id}")->assertNoContent();
        $this->list->items()->delete();
        $this->item('へそくり', 5, $this->privateGroup($this->owner, '自分用', 2));

        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/public-content")->assertUnprocessable()
            ->assertJsonPath('code', 'list_has_no_items');
    }

    public function test_別のリストへのコピー・移動は、自分に見える項目とグループだけ(): void
    {
        $own = PackingList::factory()->for($this->member)->create(['grouping_revision' => 7, 'updated_at' => now()->subDay()]);
        $pocket = $this->privateGroup($this->member, 'ポケット', 0, $own);
        $own->members()->create(['user_id' => $this->owner->id]);

        // ほかのメンバーの自分だけの項目は選べず、移し先のほかのメンバーの自分だけのグループにも入れられない
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/items/copy", [
            'item_ids' => [$this->medicine->id], 'destination_list_id' => $own->id,
        ])->assertUnprocessable()->assertJsonValidationErrors('item_ids');
        $this->actingAsUser($this->owner)->postJson("/api/lists/{$this->list->id}/items/copy", [
            'item_ids' => [$this->milk->id], 'destination_list_id' => $own->id, 'destination_group_id' => $pocket->id,
        ])->assertUnprocessable()->assertJsonValidationErrors('destination_group_id');

        // 本人の自分だけの項目を、本人の自分だけのグループへ移すと、どちらのリストもみんなの版を変えない
        $this->actingAsUser($this->member)->postJson("/api/lists/{$this->list->id}/items/move", [
            'item_ids' => [$this->medicine->id], 'destination_list_id' => $own->id, 'destination_group_id' => $pocket->id,
        ])->assertOk();
        $this->assertSame($pocket->id, $this->medicine->fresh()->group_id);
        $this->assertSharedUnchanged();
        $this->assertSame(7, $own->fresh()->grouping_revision);
    }

    public function test_自分だけのグループの版は、リストを消すと一緒に消える(): void
    {
        $this->actingAsUser($this->member)->patchJson("/api/groups/{$this->secret->id}", ['name' => 'くすり'])->assertOk();
        $this->assertSame(1, DB::table('packing_list_private_revisions')->where('packing_list_id', $this->list->id)->count());

        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}")->assertNoContent();
        // D-260：次の日の0時の整理でリストと一緒に消える
        $this->purgeTrash();
        $this->assertSame(0, DB::table('packing_list_private_revisions')->count());
    }
}
