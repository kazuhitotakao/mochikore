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
 * V-29・D-248 旧画面が送るグループの種類 check_mode（normal・repeat）。
 * 繰り返し利用は項目ごとに持つので（D-243）、repeat が来たら中の項目を繰り返し利用にして、グループは normal のまま保存する。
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

    private function assertListUntouched(): void
    {
        $list = $this->list->fresh();
        $this->assertSame(4, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isBefore(now()->subHours(12)));
    }

    public function test_repeatを送ると中の項目を繰り返し利用にし、グループはnormalのまま返す(): void
    {
        $deleted = PackingListItem::factory()->for($this->list)->create(['name' => '塩', 'sort_order' => 3, 'group_id' => $this->other->id]);
        $deleted->delete();

        $this->change($this->other, 'repeat')
            ->assertOk()
            ->assertExactJson(['data' => [
                'id' => $this->other->id, 'name' => 'その他の買い物', 'sort_order' => 1, 'check_mode' => 'normal', 'is_private' => false, 'is_hidden' => false,
            ]]);

        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        $this->assertTrue($this->miso->fresh()->is_repeating);
        // ほかのグループの項目と、削除済みの項目は変えない（API-90 と同じ）
        $this->assertFalse($this->milk->fresh()->is_repeating);
        $this->assertFalse(PackingListItem::withTrashed()->find($deleted->id)->is_repeating);
        // 項目の設定だけなので、API-90 と同じく版も更新日時も変えない
        $this->assertListUntouched();
    }

    public function test_もう繰り返し利用の項目だけなら何も変えない(): void
    {
        $this->miso->forceFill(['is_repeating' => true])->save();

        $this->change($this->other, 'repeat')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $this->assertTrue($this->miso->fresh()->is_repeating);
        $this->assertListUntouched();
    }

    public function test_名前とrepeatを一度に送れ、名前だけの変更では項目の設定を変えない(): void
    {
        $this->actingAsUser($this->user)
            ->patchJson("/api/groups/{$this->other->id}", ['name' => '日用品', 'check_mode' => 'repeat'])
            ->assertOk()
            ->assertJsonPath('data.name', '日用品')
            ->assertJsonPath('data.check_mode', 'normal');
        $this->assertTrue($this->miso->fresh()->is_repeating);
        // 名前が変わったので、グループの変更として版を進める（D-109）
        $this->assertSame(5, $this->list->fresh()->grouping_revision);

        // C-03：送らなかった項目は変えない
        $this->miso->forceFill(['is_repeating' => false])->save();
        $this->patchJson("/api/groups/{$this->other->id}", ['name' => '消耗品'])
            ->assertOk()
            ->assertJsonPath('data.check_mode', 'normal');
        $this->assertFalse($this->miso->fresh()->is_repeating);
        $this->assertSame(6, $this->list->fresh()->grouping_revision);
    }

    public function test_前後の空白は削ってから比べる(): void
    {
        // C-01：Laravel 標準の空白削除の後に判定する
        $this->change($this->other, ' repeat ')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $this->assertTrue($this->miso->fresh()->is_repeating);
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

        $this->assertFalse($this->miso->fresh()->is_repeating);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_normalを送っても、項目の設定とチェックは変えない(): void
    {
        $this->miso->forceFill(['is_repeating' => true])->save();
        $this->check($this->miso);

        // 旧画面の「通常に戻す」。項目ごとの設定は、今の画面で項目ごとに戻す（D-243）
        $this->travelTo(Carbon::parse('2026-11-25 10:00:00'));
        $this->change($this->other, 'normal')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $miso = $this->miso->fresh();
        $this->assertTrue($miso->is_repeating);
        $this->assertTrue($miso->is_checked);
        $this->assertTrue($miso->last_checked_at->equalTo(Carbon::parse('2026-11-24 10:00:00')));
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }

    public function test_repeatを送っても、前の日のチェックと日付はそのまま(): void
    {
        $this->check($this->miso);

        // D-122：チェックは自動では外れない
        $this->travelTo(Carbon::parse('2026-11-25 10:00:00'));
        $this->change($this->other, 'repeat')->assertOk();

        $items = collect($this->getJson("/api/lists/{$this->list->id}")->assertOk()->json('data.items'))->keyBy('name');
        $this->assertTrue($items['味噌']['is_repeating']);
        $this->assertTrue($items['味噌']['is_checked']);
        $this->assertSame(Carbon::parse('2026-11-24 10:00:00')->toJSON(), $items['味噌']['last_checked_at']);
    }

    public function test_残っていたrepeatのグループは、repeatを送るとnormalに直す(): void
    {
        $this->other->forceFill(['check_mode' => GroupCheckMode::Repeat])->save();

        $this->change($this->other, 'repeat')->assertOk()->assertJsonPath('data.check_mode', 'normal');

        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        $this->assertTrue($this->miso->fresh()->is_repeating);
    }

    public function test_共同編集のメンバーも送れ、他人と未認証は変えられない(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);

        // D-119：中身の操作なので、メンバーも使える
        $this->change($this->other, 'repeat', $member)->assertOk();
        $this->assertTrue($this->miso->fresh()->is_repeating);

        // D-43：他人のグループは、存在しないグループと同じ404
        $this->app['auth']->forgetGuards();
        $this->change($this->usual, 'repeat', User::factory()->create())
            ->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->app['auth']->forgetGuards();
        $this->change($this->usual, 'repeat', User::factory()->unverified()->create())
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
        $this->assertFalse($this->milk->fresh()->is_repeating);
    }

    public function test_ほかのメンバーの自分だけのグループには送れない(): void
    {
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $private = PackingListGroup::factory()->for($this->list)->create(['name' => 'ひみつ', 'sort_order' => 2, 'private_user_id' => $member->id]);
        $letter = PackingListItem::factory()->for($this->list)->create(['name' => '手紙', 'sort_order' => 3, 'group_id' => $private->id]);

        // D-236：存在しないグループと同じ404
        $this->change($private, 'repeat')->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->assertFalse($letter->fresh()->is_repeating);

        $this->app['auth']->forgetGuards();
        $this->change($private, 'repeat', $member)->assertOk()->assertJsonPath('data.check_mode', 'normal');
        $this->assertTrue($letter->fresh()->is_repeating);
    }

    public function test_グループ整理のrepeatは、保存した後の中の項目を繰り返し利用にする(): void
    {
        $response = $this->saveGrouping([
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'normal'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => 'その他の買い物', 'check_mode' => 'normal'],
            ['key' => 'c', 'id' => null, 'name' => '日用品の補充', 'check_mode' => 'repeat'],
        ], [$this->milk->id => 'a', $this->miso->id => 'c'], [
            // D-183：同じ保存で足した項目も、入れたグループが repeat なら繰り返し利用にする
            'new_items' => [['key' => 'n1', 'name' => '洗剤', 'group_key' => 'c'], ['key' => 'n2', 'name' => 'パン', 'group_key' => 'a']],
            'item_ids' => [$this->milk->id, 'n2', $this->miso->id, 'n1'],
        ])->assertOk();

        $response->assertJsonPath('data.groups.*.check_mode', ['normal', 'normal', 'normal'])
            ->assertJsonPath('data.groups.2.name', '日用品の補充')
            ->assertJsonPath('data.items.*.name', ['牛乳', 'パン', '味噌', '洗剤'])
            ->assertJsonPath('data.items.*.is_repeating', [false, false, true, true])
            ->assertJsonPath('data.grouping_revision', 5);
        $this->assertSame(GroupCheckMode::Normal, PackingListGroup::where('name', '日用品の補充')->sole()->check_mode);
    }

    public function test_グループ整理で構成を変えずにrepeatだけを送ると、項目の設定だけを変える(): void
    {
        $groups = fn (string $mode) => [
            ['key' => 'a', 'id' => $this->usual->id, 'name' => 'いつもの買い物', 'check_mode' => 'normal'],
            ['key' => 'b', 'id' => $this->other->id, 'name' => 'その他の買い物', 'check_mode' => $mode],
        ];
        $assignments = [$this->milk->id => 'a', $this->miso->id => 'b'];

        $this->saveGrouping($groups('normal'), $assignments)->assertOk();
        $this->assertFalse($this->miso->fresh()->is_repeating);
        $this->assertListUntouched();

        $this->saveGrouping($groups('repeat'), $assignments)->assertOk()
            ->assertJsonPath('data.grouping_revision', 4)
            ->assertJsonPath('data.groups.1.check_mode', 'normal')
            ->assertJsonPath('data.items.*.is_repeating', [false, true]);
        $this->assertSame(GroupCheckMode::Normal, $this->other->fresh()->check_mode);
        // 項目の設定だけなので、API-90 と同じく版も更新日時も変えない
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
        // 保存した後に repeat のグループにいる項目だけが、繰り返し利用になる
        $this->assertFalse($items['牛乳']['is_repeating']);
        $this->assertTrue($items['味噌']['is_repeating']);
        $this->assertTrue($items['牛乳']['is_checked']);
        $this->assertTrue($items['味噌']['is_checked']);
        $this->assertTrue($this->milk->fresh()->last_checked_at->equalTo(Carbon::parse('2026-11-24 10:00:00')));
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
        // 全体を断るので、正しく送ったほうのグループの項目も変えない
        $this->assertFalse($this->milk->fresh()->is_repeating);
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
    }
}
