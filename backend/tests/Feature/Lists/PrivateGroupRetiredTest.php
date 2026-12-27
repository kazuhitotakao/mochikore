<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * D-282：共同編集の「自分だけ」のグループ（D-236）をやめた後の API。
 * 開いたままの旧画面が「自分だけ」で送った内容を、みんなに見える形で保存しないことと、
 * リスト単位の権限だけで見え方が決まることを確かめる。
 */
class PrivateGroupRetiredTest extends ListApiTestCase
{
    private const RETIRED = '「自分だけ」は選べなくなりました。';

    private User $owner;

    private User $member;

    private PackingList $list;

    private PackingListGroup $group;

    private PackingListItem $item;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create(['display_name' => 'ママ']);
        $this->member = User::factory()->create(['display_name' => 'パパ']);
        $this->list = PackingList::factory()->for($this->owner)->create(['grouping_revision' => 4]);
        $this->list->members()->create(['user_id' => $this->member->id]);
        $this->group = PackingListGroup::factory()->for($this->list)->create(['name' => '食品', 'sort_order' => 0]);
        $this->item = PackingListItem::factory()->for($this->list)->create(['name' => '牛乳', 'sort_order' => 1]);
    }

    /**
     * 1つのテストの中で人を入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @param  list<array<string, mixed>>  $groups
     * @return array<string, mixed>
     */
    private function grouping(array $groups, array $extra = []): array
    {
        return [
            'base_revision' => 4,
            'groups' => $groups,
            'assignments' => [['item_id' => $this->item->id, 'group_key' => null]],
            ...$extra,
        ];
    }

    public function test_旧画面が「自分だけ」で作ろうとしたグループと項目は、作らずに断る(): void
    {
        $existing = ['key' => 'g1', 'id' => $this->group->id, 'name' => '食品', 'check_mode' => 'normal', 'is_private' => false];
        $secret = ['key' => 'g2', 'id' => null, 'name' => 'ひみつ', 'check_mode' => 'normal', 'is_private' => true];

        $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->grouping([$existing, $secret], [
                'new_items' => [['key' => 'n1', 'name' => '人に見せない物', 'group_key' => 'g2']],
                'item_ids' => [$this->item->id, 'n1'],
            ]))
            ->assertUnprocessable()
            ->assertJsonPath('errors', ['groups.1.is_private' => [self::RETIRED]]);

        // 今あるグループを「自分だけ」に変える送り方も、同じく断る
        $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->grouping([['is_private' => true] + $existing]))
            ->assertUnprocessable()
            ->assertJsonPath('errors', ['groups.0.is_private' => [self::RETIRED]]);

        // みんなに見えるグループ・項目としても作っていない
        $this->assertSame(['食品'], $this->list->groups()->pluck('name')->all());
        $this->assertSame(['牛乳'], $this->list->items()->pluck('name')->all());
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.groups.*.name', ['食品'])
            ->assertJsonPath('data.items.*.name', ['牛乳']);
    }

    public function test_旧画面が送る_is_private_の_false_は、受け取って使わない(): void
    {
        $response = $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->grouping([
                ['key' => 'g1', 'id' => $this->group->id, 'name' => '食品', 'check_mode' => 'normal', 'is_private' => false],
                ['key' => 'g2', 'id' => null, 'name' => '日用品', 'check_mode' => 'normal', 'is_private' => false],
            ]))
            ->assertOk()
            ->assertJsonPath('data.grouping_revision', 5)
            ->assertJsonPath('data.groups.*.name', ['食品', '日用品']);
        $this->assertArrayNotHasKey('is_private', $response->json('data.groups.0'));
        $this->assertArrayNotHasKey('is_collaborative', $response->json('data'));

        // 足したグループは、ほかのメンバーにも見える
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.groups.*.name', ['食品', '日用品']);
        // true・false 以外は、今までどおり入力エラー
        $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->grouping([
                ['key' => 'g1', 'id' => $this->group->id, 'name' => '食品', 'check_mode' => 'normal', 'is_private' => 'yes'],
            ]))
            ->assertUnprocessable()
            ->assertJsonPath('errors', ['groups.0.is_private' => ['共有の設定を選び直してください。']]);
    }

    public function test_グループの変更でも、「自分だけ」にする送り方は断り、false_は使わない(): void
    {
        $url = "/api/groups/{$this->group->id}";

        // 名前と一緒に送っても、どれも変えない
        $this->actingAsUser($this->member)->patchJson($url, ['name' => 'ひみつ', 'is_private' => true])
            ->assertUnprocessable()
            ->assertJsonPath('errors', ['is_private' => [self::RETIRED]]);
        $this->assertSame('食品', $this->group->fresh()->name);

        // 旧画面の「みんなで共有にする」は、何も変えずに今のグループを返す
        $response = $this->actingAsUser($this->member)->patchJson($url, ['is_private' => false])
            ->assertOk()
            ->assertJsonPath('data.name', '食品');
        $this->assertArrayNotHasKey('is_private', $response->json('data'));
        $this->assertSame(4, $this->list->fresh()->grouping_revision);

        $this->actingAsUser($this->member)->patchJson($url, ['name' => '食べ物', 'is_private' => false])
            ->assertOk()
            ->assertJsonPath('data.name', '食べ物');
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
    }

    public function test_内容・グループ整理・グループの応答に、is_private_と_is_collaborative_を返さない(): void
    {
        $detail = $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")->assertOk();
        $this->assertSame(['id', 'name', 'sort_order', 'is_checked', 'check_mode', 'is_hidden'], array_keys($detail->json('data.groups.0')));

        $grouping = $this->getJson("/api/lists/{$this->list->id}/grouping")->assertOk();
        $this->assertSame(['id', 'name', 'sort_order', 'check_mode', 'is_hidden'], array_keys($grouping->json('data.groups.0')));
        $this->assertArrayNotHasKey('is_collaborative', $grouping->json('data'));

        $converted = $this->postJson("/api/items/{$this->item->id}/convert-to-group")->assertCreated();
        $this->assertArrayNotHasKey('is_private', $converted->json('data.group'));
    }

    public function test_どのグループも、所有者とメンバーの全員に見え、ほかの人には見えない(): void
    {
        // メンバーが足したグループと項目
        $this->actingAsUser($this->member)
            ->putJson("/api/lists/{$this->list->id}/grouping", $this->grouping([
                ['key' => 'g1', 'id' => $this->group->id, 'name' => '食品', 'check_mode' => 'normal'],
                ['key' => 'g2', 'id' => null, 'name' => 'パパの物', 'check_mode' => 'normal'],
            ], [
                'new_items' => [['key' => 'n1', 'name' => 'ビール', 'group_key' => 'g2']],
                'item_ids' => [$this->item->id, 'n1'],
            ]))
            ->assertOk();
        $beer = $this->list->items()->where('name', 'ビール')->sole();

        // 所有者にも見え、変えられる
        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertJsonPath('data.groups.*.name', ['食品', 'パパの物'])
            ->assertJsonPath('data.items.*.name', ['牛乳', 'ビール']);
        $this->actingAsUser($this->owner)->patchJson("/api/items/{$beer->id}", ['is_checked' => true])->assertOk();
        $this->actingAsUser($this->owner)->getJson("/api/items/{$beer->id}/check-history")->assertOk()->assertJsonCount(1, 'data');

        // リストの所有者でもメンバーでもない人には、リスト・項目・グループ・履歴のどれも404（リスト単位の権限、D-43・D-119）
        $stranger = User::factory()->create();
        $this->actingAsUser($stranger)->getJson("/api/lists/{$this->list->id}")->assertNotFound();
        $this->getJson("/api/lists/{$this->list->id}/grouping")->assertNotFound();
        $this->patchJson("/api/items/{$beer->id}", ['name' => '書き換え'])->assertNotFound();
        $this->getJson("/api/items/{$beer->id}/check-history")->assertNotFound();
        $this->patchJson("/api/groups/{$beer->group_id}", ['name' => '書き換え'])->assertNotFound();
        $this->assertSame('ビール', $beer->fresh()->name);
    }

    public function test_抜けた・外された・退会した人が足した項目とグループは、消えずに残る(): void
    {
        $other = User::factory()->create(['display_name' => 'けん']);
        $leaving = User::factory()->create(['display_name' => 'あや']);
        $this->list->members()->create(['user_id' => $other->id]);
        $this->list->members()->create(['user_id' => $leaving->id]);

        // 3人がそれぞれ、グループと項目を足す
        $added = [];
        foreach ([[$this->member, 'パパの物', 'ビール'], [$other, 'けんの物', 'おやつ'], [$leaving, 'あやの物', 'ノート']] as [$user, $groupName, $itemName]) {
            $this->actingAsUser($user)
                ->postJson("/api/lists/{$this->list->id}/items/paste", [
                    'items' => [],
                    'groups' => [['name' => $groupName, 'items' => [['name' => $itemName, 'is_checked' => true]]]],
                ])
                ->assertCreated();
            $added[] = [$groupName, $itemName];
        }

        // 抜ける（整理の時間が過ぎた後も）
        $this->actingAsUser($leaving)->deleteJson("/api/lists/{$this->list->id}/membership")->assertNoContent();
        $this->travel(PackingList::TRASH_GRACE_MINUTES + 1)->minutes();
        $this->artisan('maintenance:cleanup')->assertSuccessful();
        // 所有者が外す
        $memberRow = $this->list->members()->where('user_id', $other->id)->sole();
        $this->actingAsUser($this->owner)->deleteJson("/api/lists/{$this->list->id}/members/{$memberRow->id}")->assertNoContent();
        // 退会する
        $this->actingAsUser($this->member)->deleteJson('/api/me', ['password' => 'password'])->assertNoContent();

        $this->actingAsUser($this->owner)->getJson("/api/lists/{$this->list->id}")
            ->assertOk()
            ->assertJsonPath('data.groups.*.name', ['食品', ...array_column($added, 0)])
            ->assertJsonPath('data.items.*.name', ['牛乳', ...array_column($added, 1)])
            ->assertJsonPath('data.items.*.is_checked', [false, true, true, true]);
        // チェックの履歴も残る（付けた人の名前は、いなくなった人の分を出さない）
        foreach ($this->list->items()->where('is_checked', true)->get() as $item) {
            $this->getJson("/api/items/{$item->id}/check-history")
                ->assertOk()
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.checked_by', null);
        }
    }

    public function test_「自分だけ」のグループが残っていたら、この版への切り替えを止める(): void
    {
        $guard = require database_path('migrations/2026_12_27_144817_ensure_no_private_groups_remain.php');

        // 残っていなければ通る。本人だけの版の数字（中身ではなく、もう読まない）が残っていても止めない
        DB::table('packing_list_private_revisions')->insert(['packing_list_id' => $this->list->id, 'user_id' => $this->owner->id, 'revision' => 7]);
        $guard->up();

        // 残っていたら止める。件数だけを知らせ、名前は出さない
        $secret = PackingListGroup::factory()->for($this->list)->create(['name' => 'パパ用', 'sort_order' => 1]);
        $secretItem = PackingListItem::factory()->for($this->list)->create(['name' => 'ビール', 'group_id' => $secret->id, 'sort_order' => 2]);
        DB::table('packing_list_groups')->where('id', $secret->id)->update(['private_user_id' => $this->member->id]);
        try {
            $guard->up();
            $this->fail('「自分だけ」のグループが残っているのに、止まらなかった');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('1件残っています', $e->getMessage());
            $this->assertStringNotContainsString('パパ用', $e->getMessage());
            $this->assertStringNotContainsString('ビール', $e->getMessage());
        }

        // 何も変えない（グループ・項目・版の数字）
        $this->assertSame($this->member->id, DB::table('packing_list_groups')->where('id', $secret->id)->value('private_user_id'));
        $this->assertSame($secret->id, $secretItem->fresh()->group_id);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->assertSame(7, DB::table('packing_list_private_revisions')->where('packing_list_id', $this->list->id)->value('revision'));
    }
}
