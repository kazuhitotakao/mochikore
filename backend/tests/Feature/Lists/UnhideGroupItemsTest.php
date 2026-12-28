<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * API-98・V-49・D-294：グループの中の隠した項目をまとめて再表示する。
 * 画面が見ていた項目だけを、1回の保存で変える。ほかのメンバーが後から隠した項目・グループは、隠れたままにする。
 */
class UnhideGroupItemsTest extends ListApiTestCase
{
    private User $user;

    private User $family;

    private PackingList $list;

    private PackingListGroup $baby;

    /** 隠した項目（チェック済み） */
    private PackingListItem $wipes;

    /** 隠した項目（未チェック・メモあり） */
    private PackingListItem $bottle;

    /** 見えている項目 */
    private PackingListItem $diaper;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->family = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 3,
            'updated_at' => now()->subDay()->startOfSecond(),
        ]);
        $this->list->members()->create(['user_id' => $this->family->id]);
        $this->baby = PackingListGroup::factory()->for($this->list)->create(['name' => '赤ちゃん用品', 'sort_order' => 1]);
        $this->diaper = $this->item('おむつ', 1, ['is_hidden' => false]);
        $this->wipes = $this->item('おしりふき', 2, ['is_checked' => true, 'last_checked_at' => now()->subDays(3)->startOfSecond(), 'checked_by' => $this->family->id]);
        $this->bottle = $this->item('哺乳瓶', 3, ['memo' => '240ml', 'edited_by' => $this->family->id]);
    }

    /**
     * @param  array<string, mixed>  $values
     */
    private function item(string $name, int $order, array $values = []): PackingListItem
    {
        $item = PackingListItem::factory()->for($this->list)->create(['name' => $name, 'sort_order' => $order]);
        $item->forceFill(['group_id' => $this->baby->id, 'is_hidden' => true, ...$values])->save();

        return $item;
    }

    /**
     * @param  list<int>  $itemIds
     */
    private function unhide(array $itemIds, ?PackingListGroup $group = null): TestResponse
    {
        return $this->postJson('/api/groups/'.($group ?? $this->baby)->id.'/unhide-items', ['item_ids' => $itemIds]);
    }

    public function test_隠した項目をまとめて再表示し、チェック・履歴・並び・版は変えない(): void
    {
        $keep = ['id', 'group_id', 'name', 'memo', 'sort_order', 'is_checked', 'last_checked_at', 'checked_by', 'edited_by', 'unchecked_at'];
        $before = $this->list->items()->orderBy('id')->get()->map->only($keep)->all();
        $checks = DB::table('packing_list_item_checks')->count();
        $updatedAt = $this->list->updated_at;
        // 共同編集のほかのメンバーへは、1回だけ知らせる
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($this->list->id, null));

        $this->actingAsUser($this->family);
        $this->unhide([$this->bottle->id, $this->wipes->id])
            ->assertOk()
            ->assertExactJson(['data' => ['item_ids' => [$this->wipes->id, $this->bottle->id]]]);

        $this->assertSame(0, $this->list->items()->where('is_hidden', true)->count());
        $this->assertEquals($before, $this->list->items()->orderBy('id')->get()->map->only($keep)->all());
        $this->assertSame($checks, DB::table('packing_list_item_checks')->count());
        $this->assertSame(3, $this->list->refresh()->grouping_revision);
        $this->assertTrue($updatedAt->equalTo($this->list->updated_at));
    }

    public function test_画面が見ていない、後から隠された項目は隠れたままにする(): void
    {
        $this->diaper->forceFill(['is_hidden' => true])->save();

        $this->actingAsUser($this->user);
        $this->unhide([$this->wipes->id, $this->bottle->id])->assertOk()->assertJsonCount(2, 'data.item_ids');

        $this->assertTrue($this->diaper->refresh()->is_hidden);
        $this->assertFalse($this->wipes->refresh()->is_hidden);
        $this->assertFalse($this->bottle->refresh()->is_hidden);
    }

    public function test_先に再表示された項目は見えている項目として返し、消された・移された項目は飛ばす(): void
    {
        $other = PackingListGroup::factory()->for($this->list)->create(['name' => '日用品', 'sort_order' => 2]);
        $moved = $this->item('綿棒', 4, ['group_id' => $other->id]);
        $deleted = $this->item('ミルク', 5);
        $deleted->delete();
        $elsewhere = PackingListItem::factory()->create(['is_hidden' => true]);

        $this->actingAsUser($this->user);
        $this->unhide([$this->diaper->id, $this->wipes->id, $moved->id, $deleted->id, $elsewhere->id])
            ->assertOk()
            ->assertExactJson(['data' => ['item_ids' => [$this->diaper->id, $this->wipes->id]]]);

        $this->assertTrue($moved->refresh()->is_hidden);
        $this->assertTrue((bool) $deleted->refresh()->is_hidden);
        $this->assertTrue($elsewhere->refresh()->is_hidden);
        $this->assertTrue($this->bottle->refresh()->is_hidden);

        // 送り直しても同じ結果になる
        $this->unhide([$this->wipes->id])->assertOk()->assertExactJson(['data' => ['item_ids' => [$this->wipes->id]]]);
    }

    public function test_グループごと隠されていたら何も変えない(): void
    {
        $this->baby->forceFill(['is_hidden' => true])->save();

        $this->actingAsUser($this->user);
        $this->unhide([$this->wipes->id, $this->bottle->id])->assertOk()->assertExactJson(['data' => ['item_ids' => []]]);

        $this->assertTrue($this->baby->refresh()->is_hidden);
        $this->assertTrue($this->wipes->refresh()->is_hidden);
        $this->assertTrue($this->bottle->refresh()->is_hidden);
    }

    public function test_空に見えていたグループのチェックは、項目が出たら外す(): void
    {
        $this->diaper->delete();
        $this->baby->forceFill(['is_checked' => true])->save();
        $this->actingAsUser($this->user);

        // 変える項目がなければ、グループのチェックも変えない
        $this->unhide([$this->diaper->id])->assertOk()->assertExactJson(['data' => ['item_ids' => []]]);
        $this->assertTrue((bool) $this->baby->refresh()->is_checked);

        $this->unhide([$this->wipes->id, $this->bottle->id])->assertOk()->assertJsonCount(2, 'data.item_ids');
        $this->assertFalse((bool) $this->baby->refresh()->is_checked);
    }

    public function test_途中で失敗したら、どの項目も変えない(): void
    {
        $this->baby->forceFill(['is_checked' => true])->save();
        // 項目を変えた後の、グループの保存で失敗させる
        PackingListGroup::saving(fn () => throw new \RuntimeException('保存の失敗'));

        $this->actingAsUser($this->user);
        $this->unhide([$this->wipes->id, $this->bottle->id])->assertInternalServerError()->assertJsonPath('code', 'server_error');

        $this->assertTrue($this->wipes->refresh()->is_hidden);
        $this->assertTrue($this->bottle->refresh()->is_hidden);
        $this->assertTrue((bool) $this->baby->refresh()->is_checked);
    }

    public function test_使えるのは所有者とメンバーだけで、ほかの人には存在しないグループと同じ404を返す(): void
    {
        $this->unhide([$this->wipes->id])->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');

        $this->actingAsUser(User::factory()->create());
        $this->unhide([$this->wipes->id])->assertNotFound()->assertJsonPath('code', 'not_found');
        $this->postJson('/api/groups/999999999/unhide-items', ['item_ids' => [$this->wipes->id]])->assertNotFound()->assertJsonPath('code', 'not_found');

        $this->assertTrue($this->wipes->refresh()->is_hidden);
    }

    public function test_メール未認証なら403(): void
    {
        $unverified = User::factory()->unverified()->create();
        $group = PackingListGroup::factory()->for(PackingList::factory()->for($unverified)->create())->create();
        $this->actingAsUser($unverified);
        $this->unhide([1], $group)->assertForbidden()->assertJsonPath('code', 'email_not_verified');
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function invalidIds(): array
    {
        return [
            '空の配列' => [['item_ids' => []], 'item_ids'],
            'null' => [['item_ids' => null], 'item_ids'],
            '文字列' => [['item_ids' => '1'], 'item_ids'],
            'キー付き' => [['item_ids' => ['a' => 1]], 'item_ids'],
            '2,001件' => [['item_ids' => range(1, 2001)], 'item_ids'],
            '要素が文字列' => [['item_ids' => ['1']], 'item_ids.0'],
            '要素が小数' => [['item_ids' => [1.5]], 'item_ids.0'],
            '要素が0' => [['item_ids' => [0]], 'item_ids.0'],
            '同じID' => [['item_ids' => [1, 1]], 'item_ids.0'],
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidIds')]
    public function test_項目の番号の形が違うときは読み直しを案内する(array $body, string $field): void
    {
        $response = $this->actingAsUser($this->user)->postJson("/api/groups/{$this->baby->id}/unhide-items", $body)
            ->assertUnprocessable()->assertJsonPath('code', 'validation_error');

        $this->assertSame('再表示する項目の情報が正しくありません。リストを読み直してください。', $response->json('errors')[$field][0] ?? null);
        $this->assertTrue($this->wipes->refresh()->is_hidden);
    }

    public function test_本文がない送信と、決めていない項目は受け付けない(): void
    {
        $this->actingAsUser($this->user);

        $this->postJson("/api/groups/{$this->baby->id}/unhide-items")->assertUnprocessable()->assertJsonPath('code', 'validation_error');
        $this->postJson("/api/groups/{$this->baby->id}/unhide-items", ['item_ids' => [$this->wipes->id], 'is_hidden' => false])
            ->assertUnprocessable()->assertJsonPath('errors.is_hidden.0', 'この項目は送信できません。');
        $this->assertTrue($this->wipes->refresh()->is_hidden);
    }

    public function test_追加で再表示したグループをすべて再表示した後に取り消しても、グループは隠れない(): void
    {
        // D-293：グループごと隠した状態から、おむつだけを追加する
        $this->list->items()->update(['is_hidden' => false]);
        $this->baby->forceFill(['is_hidden' => true])->save();
        $this->actingAsUser($this->user);
        $reopened = $this->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'item_ids' => [$this->diaper->id], 'unhide_item_ids' => [$this->diaper->id], 'saved_item_ids' => [], 'base_revision' => 3,
        ])->assertCreated()->json('data.reopened_groups.0');
        $this->assertTrue($this->wipes->refresh()->is_hidden);

        $this->unhide([$this->wipes->id, $this->bottle->id])->assertOk()->assertJsonCount(2, 'data.item_ids');

        $this->patchJson("/api/items/{$this->diaper->id}", ['is_hidden' => true, 'undo_reuse' => true, 'reopened_group' => $reopened])
            ->assertOk()->assertJsonPath('data.is_hidden', true)->assertJsonPath('data.is_group_hidden', false);
        $this->assertFalse($this->baby->refresh()->is_hidden);
        $this->assertFalse($this->wipes->refresh()->is_hidden);
        $this->assertFalse($this->bottle->refresh()->is_hidden);
    }
}
