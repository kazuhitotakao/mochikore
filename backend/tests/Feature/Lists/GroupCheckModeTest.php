<?php

namespace Tests\Feature\Lists;

use App\Enums\GroupCheckMode;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * V-29・D-248・D-264 旧画面が送るグループの種類 check_mode（normal・repeat）。
 * D-264 で繰り返し利用の設定をやめたので、repeat が来てもグループは normal のまま保存し、中の項目の設定（is_repeating）も変えない。
 * SC-07 の見出しからは API-44、グループ整理（SC-09）からは API-30 で送られていた。
 */
class GroupCheckModeTest extends ListApiTestCase
{
    private const MESSAGE = 'グループの種類を選び直してください。';

    private User $user;

    private PackingList $list;

    private PackingListGroup $usual;

    private PackingListGroup $other;

    private PackingListItem $milk;

    private PackingListItem $miso;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(Carbon::parse('2026-11-24 10:00:00'));
        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 4,
            'updated_at' => now()->subDay(),
        ]);
        $this->usual = PackingListGroup::factory()->for($this->list)->create(['name' => 'いつもの買い物', 'sort_order' => 0]);
        $this->other = PackingListGroup::factory()->for($this->list)->create(['name' => 'その他の買い物', 'sort_order' => 1]);
        $this->milk = PackingListItem::factory()->for($this->list)->create(['name' => '牛乳', 'sort_order' => 1, 'group_id' => $this->usual->id]);
        $this->miso = PackingListItem::factory()->for($this->list)->create(['name' => '味噌', 'sort_order' => 2, 'group_id' => $this->other->id]);
    }

    private function change(PackingListGroup $group, mixed $checkMode, ?User $as = null): TestResponse
    {
        return $this->actingAsUser($as ?? $this->user)->patchJson("/api/groups/{$group->id}", ['check_mode' => $checkMode]);
    }

    private function check(PackingListItem $item): void
    {
        $this->actingAsUser($this->user)->patchJson("/api/items/{$item->id}", ['is_checked' => true])->assertOk();
    }

    /**
     * @param  list<array<string, mixed>>  $groups
     * @param  array<int, string|null>  $groupKeys  持ち物ID → group_key
     * @param  array<string, mixed>  $more
     */
    private function saveGrouping(array $groups, array $groupKeys, array $more = []): TestResponse
    {
        return $this->actingAsUser($this->user)->putJson("/api/lists/{$this->list->id}/grouping", [
            'base_revision' => $this->list->fresh()->grouping_revision,
            'groups' => $groups,
            'assignments' => array_map(
                fn (int $id) => ['item_id' => $id, 'group_key' => $groupKeys[$id]],
                array_keys($groupKeys),
            ),
            ...$more,
        ]);
    }

    /**
     * D-264：繰り返し利用の設定（列だけ残している is_repeating）を新しく書いていないこと。
     */
    private function assertNoRepeatingItems(): void
    {
        $this->assertSame([], PackingListItem::withTrashed()->where('is_repeating', true)->pluck('id')->all());
    }

    private function assertListUntouched(): void
    {
        $list = $this->list->fresh();
        $this->assertSame(4, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isBefore(now()->subHours(12)));
    }

    public function test_repeatを送ってもグループはnormalのまま返し、中の項目は変えない(): void
    {
        $deleted = PackingListItem::factory()->for($this->list)->create(['name' => '塩', 'sort_order' => 3, 'group_id' => $this->other->id]);
        $deleted->delete();

        $this->change($this->other, 'repeat')
            ->assertOk()
            ->assertExactJson(['data' => [
                'id' => $this->other->id, 'name' => 'その他の買い物', 'sort_order' => 1, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false,
            ]]);

        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        $this->assertNoRepeatingItems();
        // 何も変わらないので、版も更新日時も変えない
        $this->assertListUntouched();
    }

    public function test_名前とrepeatを一度に送れ、名前だけを変える(): void
    {
        $this->actingAsUser($this->user)
            ->patchJson("/api/groups/{$this->other->id}", ['name' => '日用品', 'check_mode' => 'repeat'])
            ->assertOk()
            ->assertJsonPath('data.name', '日用品')
            ->assertJsonPath('data.check_mode', 'normal');
        $this->assertNoRepeatingItems();
        // 名前が変わったので、グループの変更として版を進める（D-109）
        $this->assertSame(5, $this->list->fresh()->grouping_revision);
    }

    public function test_前後の空白は削ってから比べる(): void
    {
        // C-01：Laravel 標準の空白削除の後に判定する
        $this->change($this->other, ' repeat ')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $this->assertNoRepeatingItems();
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function invalidCheckModes(): array
    {
        return [
            'null' => [null],
            '空欄' => [''],
            '空白だけ' => ['  '],
            '定義外の値' => ['hidden'],
            '大文字' => ['REPEAT'],
            '数値' => [1],
            '真偽値' => [true],
            '配列' => [['repeat']],
        ];
    }

    #[DataProvider('invalidCheckModes')]
    public function test_グループの種類が正しくなければ422で何も変えない(mixed $checkMode): void
    {
        $this->change($this->other, $checkMode)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.check_mode', [self::MESSAGE]);

        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_normalとrepeatのどちらでも、前の設定とチェックと日付はそのまま(): void
    {
        // D-264：やめる前に繰り返し利用にしていた項目の設定は、列に残したまま変えない
        $this->miso->forceFill(['is_repeating' => true])->save();
        $this->check($this->miso);

        // D-122：チェックは自動では外れない
        $this->travelTo(Carbon::parse('2026-11-25 10:00:00'));
        foreach (['normal', 'repeat'] as $mode) {
            $this->change($this->other, $mode)->assertOk()->assertJsonPath('data.check_mode', 'normal');
        }

        $this->assertDatabaseHas('packing_list_items', ['id' => $this->miso->id, 'is_repeating' => true]);
        $items = collect($this->getJson("/api/lists/{$this->list->id}")->assertOk()->json('data.items'))->keyBy('name');
        $this->assertArrayNotHasKey('is_repeating', $items['味噌']);
        $this->assertTrue($items['味噌']['is_checked']);
        $this->assertSame(Carbon::parse('2026-11-24 10:00:00')->toJSON(), $items['味噌']['last_checked_at']);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_残っていたrepeatのグループは、repeatを送るとnormalに直す(): void
    {
        $this->other->forceFill(['check_mode' => GroupCheckMode::Repeat])->save();

        $this->change($this->other, 'repeat')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        $this->assertNoRepeatingItems();
    }

    public function test_共同編集のメンバーも送れ、他人と未認証は変えられない(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        // D-119：中身の操作なので、メンバーも使える
        $this->change($this->other, 'repeat', $member)->assertOk()->assertJsonPath('data.check_mode', 'normal');

        // D-43：他人のグループは、存在しないグループと同じ404
        $this->app['auth']->forgetGuards();
        $this->change($this->usual, 'repeat', User::factory()->create())
            ->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->app['auth']->forgetGuards();
        $this->change($this->usual, 'repeat', User::factory()->unverified()->create())
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->assertNoRepeatingItems();
    }

    public function test_ほかのメンバーの自分だけのグループには送れない(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $private = PackingListGroup::factory()->for($this->list)->create(['name' => 'ひみつ', 'sort_order' => 2, 'private_user_id' => $member->id]);
        PackingListItem::factory()->for($this->list)->create(['name' => '手紙', 'sort_order' => 3, 'group_id' => $private->id]);

        // D-236：存在しないグループと同じ404
        $this->change($private, 'repeat')->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->app['auth']->forgetGuards();
        $this->change($private, 'repeat', $member)->assertOk()->assertJsonPath('data.check_mode', 'normal');
        $this->assertNoRepeatingItems();
    }

    public function test_グループ整理のrepeatもnormalで保存し、中の項目は変えない(): void
    {
        $response = $this->saveGrouping([
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'normal'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => 'その他の買い物', 'check_mode' => 'normal'],
            ['key' => 'c', 'id' => null, 'name' => '日用品の補充', 'check_mode' => 'repeat'],
        ], [$this->milk->id => 'a', $this->miso->id => 'c'], [
            // D-183：同じ保存で足した項目も、繰り返し利用にはしない
            'new_items' => [['key' => 'n1', 'name' => '洗剤', 'group_key' => 'c'], ['key' => 'n2', 'name' => 'パン', 'group_key' => 'a']],
            'item_ids' => [$this->milk->id, 'n2', $this->miso->id, 'n1'],
        ])->assertOk();

        $response->assertJsonPath('data.groups.*.check_mode', ['normal', 'normal', 'normal'])
            ->assertJsonPath('data.groups.2.name', '日用品の補充')
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン', '味噌', '洗剤'])
            ->assertJsonMissingPath('data.items.0.is_repeating')
            ->assertJsonPath('data.grouping_revision', 5);
        $this->assertSame(GroupCheckMode::Normal, PackingListGroup::where('name', '日用品の補充')->sole()->check_mode);
        $this->assertNoRepeatingItems();
    }

    public function test_グループ整理で構成を変えずにrepeatだけを送っても、何も変えない(): void
    {
        $groups = fn (string $mode) => [
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'normal'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => 'その他の買い物', 'check_mode' => $mode],
        ];
        $assignments = [$this->milk->id => 'a', $this->miso->id => 'b'];

        foreach (['normal', 'repeat'] as $mode) {
            $this->saveGrouping($groups($mode), $assignments)->assertOk()
                ->assertJsonPath('data.grouping_revision', 4)
                ->assertJsonPath('data.groups.1.check_mode', 'normal');
        }
        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        $this->assertNoRepeatingItems();
        $this->assertListUntouched();
    }

    public function test_グループ整理でrepeatのグループへ出し入れしても、チェックと日付を保つ(): void
    {
        $this->check($this->milk);
        $this->check($this->miso);

        // D-122：日付が変わった後に保存しても、チェックは外さない。牛乳は normal のグループへ、味噌は repeat のグループへ
        $this->travelTo(Carbon::parse('2026-11-25 10:00:00'));
        $response = $this->saveGrouping([
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'repeat'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => 'その他の買い物', 'check_mode' => 'normal'],
        ], [$this->milk->id => 'b', $this->miso->id => 'a'])->assertOk();

        $items = collect($response->json('data.items'))->keyBy('name');
        $this->assertSame($this->other->id, $items['牛乳']['group_id']);
        $this->assertTrue($items['牛乳']['is_checked']);
        $this->assertTrue($items['味噌']['is_checked']);
        $this->assertTrue($this->milk->fresh()->last_checked_at->equalTo(Carbon::parse('2026-11-24 10:00:00')));
        $this->assertNoRepeatingItems();
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function invalidGroupingCheckModes(): array
    {
        return [
            '省略' => [[]],
            'null' => [['check_mode' => null]],
            '定義外の値' => [['check_mode' => 'hidden']],
            '数値' => [['check_mode' => 1]],
            '配列' => [['check_mode' => ['repeat']]],
        ];
    }

    /**
     * @param  array<string, mixed>  $checkMode
     */
    #[DataProvider('invalidGroupingCheckModes')]
    public function test_グループ整理でグループの種類が正しくなければ422で何も変えない(array $checkMode): void
    {
        $this->saveGrouping([
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'repeat'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => '日用品', ...$checkMode],
        ], [$this->milk->id => 'a', $this->miso->id => 'b'])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors', ['groups.1.check_mode' => [self::MESSAGE]]);

        $this->assertSame('その他の買い物', $this->other->fresh()->name);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }
}
