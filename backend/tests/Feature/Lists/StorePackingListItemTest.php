<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * API-10 持ち物の追加（F-05、V-08・C-05、D-24・D-29・D-34・D-59）。
 */
class StorePackingListItemTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create(['updated_at' => now()->subDay()]);
    }

    public function test_未分類・未チェックで末尾に追加し、持ち物1件を返す(): void
    {
        PackingListItem::factory()->for($this->list)->create(['sort_order' => 4]);

        $response = $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => ' 歯ブラシ ']);

        $item = PackingListItem::latest('id')->first();
        $response->assertCreated()->assertExactJson([
            'data' => [
                'id' => $item->id,
                'name' => '歯ブラシ',
                'memo' => null,
                'group_id' => null,
                'above_group_id' => null,
                'sort_order' => 5,
                'is_checked' => false,
                'is_hidden' => false,
                'last_checked_at' => null,
                'previous_checked_at' => null,
                // D-130・D-223：個人用のリストでは、チェックした人・足した人を返さない
                'checked_by' => null,
                'edited_by' => null,
            ],
        ]);

        $list = $this->list->fresh();
        // D-59：構造を変えたので、分類の保存・一括追加の競合を見つけられるよう増やす
        $this->assertSame(1, $list->grouping_revision);
        // D-24：持ち物を追加したリストは一覧の上に戻る
        $this->assertTrue($list->updated_at->isAfter(now()->subMinute()));
    }

    public function test_削除済みの番号は使わず、削除していない持ち物の最大値の次にする(): void
    {
        PackingListItem::factory()->for($this->list)->create(['sort_order' => 1]);
        PackingListItem::factory()->for($this->list)->create(['sort_order' => 9, 'deleted_at' => now()]);

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '靴下'])
            ->assertCreated()
            ->assertJsonPath('data.sort_order', 2);
    }

    public function test_同じ名前でも別の持ち物として追加する(): void
    {
        // D-29
        foreach ([1, 2] as $_) {
            $this->actingAsUser($this->user)
                ->postJson("/api/lists/{$this->list->id}/items", ['name' => '靴下'])
                ->assertCreated();
        }

        $this->assertSame(2, $this->list->items()->where('name', '靴下')->count());
    }

    public function test_同じグループで元の項目の直後に順に追加する(): void
    {
        $group = PackingListGroup::factory()->for($this->list)->create();
        $items = PackingListItem::factory()->for($this->list)->for($group, 'group')
            ->createMany([
                ['name' => 'A', 'sort_order' => 1],
                ['name' => 'B', 'sort_order' => 1],
                ['name' => 'C', 'sort_order' => 2],
            ]);
        $other = PackingListItem::factory()->for($this->list)->create(['sort_order' => 2]);
        $anchorId = $items[0]->id;

        foreach (['追加1', '追加2'] as $name) {
            $response = $this->actingAsUser($this->user)
                ->postJson("/api/lists/{$this->list->id}/items", [
                    'name' => $name,
                    'memo' => '追加メモ',
                    'insert_after' => ['group_id' => $group->id, 'item_id' => $anchorId],
                ])->assertCreated()
                ->assertJsonPath('data.group_id', $group->id)
                ->assertJsonPath('data.memo', '追加メモ')
                ->assertJsonPath('data.is_checked', false);
            $anchorId = $response->json('data.id');
        }

        $this->assertSame(['A', '追加1', '追加2', 'B', 'C'], $this->list->items()->where('group_id', $group->id)
            ->orderBy('sort_order')->orderBy('id')->pluck('name')->all());
        $this->assertSame(2, $other->fresh()->sort_order);
        $this->assertSame(2, $this->list->fresh()->grouping_revision);
    }

    public function test_無効な位置では未分類に振り替えず何も追加しない(): void
    {
        $group = PackingListGroup::factory()->for($this->list)->create();
        $moved = PackingListItem::factory()->for($this->list)->create();
        $url = "/api/lists/{$this->list->id}/items";

        $this->actingAsUser($this->user)->postJson($url, [
            'name' => '追加',
            'insert_after' => ['group_id' => $group->id, 'item_id' => $moved->id],
        ])->assertUnprocessable()->assertJsonValidationErrors('insert_after');
        $this->actingAsUser($this->user)->postJson($url, [
            'name' => '追加',
            'insert_after' => ['group_id' => $group->id],
        ])->assertUnprocessable()->assertJsonValidationErrors('insert_after.item_id');

        $this->assertSame(1, $this->list->items()->count());
        $this->assertSame(0, $this->list->fresh()->grouping_revision);
    }

    public function test_グループは受け取らず、未分類で追加する(): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '靴下', 'group_id' => 1, 'is_checked' => true])
            ->assertCreated()
            ->assertJsonPath('data.group_id', null)
            ->assertJsonPath('data.is_checked', false);
    }

    public function test_200件あっても、安全上限より少なければ追加できる(): void
    {
        // D-34・D-97：ふだん意識する上限は設けない（利用者の指示で200件から変更）。安全上限は2,000件
        PackingListItem::factory()->count(200)->for($this->list)->create();

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '201件目'])
            ->assertCreated()
            ->assertJsonPath('data.name', '201件目');

        $this->assertSame(201, $this->list->items()->count());
        $this->assertSame(1, $this->list->fresh()->grouping_revision);
    }

    public function test_2000件までは追加でき、超える追加は422で保存しない(): void
    {
        // D-97：削除済みは数えない
        $this->fillItems($this->list, 1999);
        PackingListItem::factory()->for($this->list)->create(['deleted_at' => now()]);

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '2000件目'])
            ->assertCreated();
        $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '2001件目'])
            ->assertUnprocessable()
            ->assertExactJson(['message' => '1つのリストに入れられる項目は2,000件までです。', 'code' => 'item_limit_reached']);

        $this->assertSame(2000, $this->list->items()->count());
        $this->assertSame(1, $this->list->fresh()->grouping_revision);
        // 断った追加は、1時間の件数に数えない
        $this->assertSame(1, $this->itemAdditions($this->user));
    }

    public function test_1時間に1000件を超える追加は429で保存せず、時間がたてば追加できる(): void
    {
        // D-97：この1時間に999件増やした状態から始める
        $this->useItemAdditions($this->user, 999);

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '1000件目'])
            ->assertCreated();
        $response = $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '1001件目'])
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests');

        $retryAfter = $response->json('retry_after');
        $this->assertIsInt($retryAfter);
        $this->assertGreaterThan(0, $retryAfter);
        $this->assertLessThanOrEqual(3600, $retryAfter);
        $this->assertSame(1, $this->list->items()->count());
        $this->assertSame(1, $this->list->fresh()->grouping_revision);

        $this->travel($retryAfter + 1)->seconds();
        $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '時間がたった後'])
            ->assertCreated();
    }

    public function test_回数はリストをまたいで本人ごとに数え、ほかの利用者には影響しない(): void
    {
        $this->useItemAdditions($this->user, 1000);
        $otherList = PackingList::factory()->for($this->user)->create();
        $other = User::factory()->create();
        $othersList = PackingList::factory()->for($other)->create();

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$otherList->id}/items", ['name' => '別のリスト'])
            ->assertTooManyRequests();
        $this->app['auth']->forgetGuards();
        $this->actingAsUser($other)
            ->postJson("/api/lists/{$othersList->id}/items", ['name' => 'ほかの利用者'])
            ->assertCreated();
    }

    public function test_入力エラーで断った追加は回数に数えない(): void
    {
        $this->useItemAdditions($this->user, 999);

        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => ''])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        $this->assertSame(999, $this->itemAdditions($this->user));
        $this->postJson("/api/lists/{$this->list->id}/items", ['name' => '1000件目'])
            ->assertCreated();
    }

    /**
     * @return array<string, array{mixed, string}>
     */
    public static function invalidNames(): array
    {
        return [
            'なし' => [null, '項目名を入力してください。'],
            '空白だけ' => [" \u{3000}", '項目名を入力してください。'],
            '文字でない' => [1, '項目名を文字で入力してください。'],
            '101文字' => [str_repeat('あ', 101), '項目名は100文字以内で入力してください。'],
            '途中に改行' => ["歯\nブラシ", '項目名は改行せずに入力してください。'],
            '途中にタブ' => ["歯\tブラシ", '項目名は改行せずに入力してください。'],
        ];
    }

    #[DataProvider('invalidNames')]
    public function test_名前が正しくなければ422で、追加しない(mixed $name, string $message): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => $name])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.name', [$message]);

        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(0, $this->list->fresh()->grouping_revision);
    }

    public function test_100文字はコードポイントで数えて受け付ける(): void
    {
        $this->actingAsUser($this->user)
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => str_repeat('😀', 100)])
            ->assertCreated();
    }

    public function test_他人のリストには、存在しないリストと同じ404で追加しない(): void
    {
        // D-43
        $othersList = PackingList::factory()->create();

        foreach ([$othersList->id, 999999] as $id) {
            $this->actingAsUser($this->user)
                ->postJson("/api/lists/{$id}/items", ['name' => '靴下'])
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }
        $this->assertSame(0, $othersList->items()->count());
    }

    public function test_メール未認証なら403、ログインしていなければ401(): void
    {
        $unverified = User::factory()->unverified()->create();
        $list = PackingList::factory()->for($unverified)->create();

        $this->actingAsUser($unverified)
            ->postJson("/api/lists/{$list->id}/items", ['name' => '靴下'])
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');

        $this->app['auth']->forgetGuards();
        $this->withoutToken()
            ->postJson("/api/lists/{$this->list->id}/items", ['name' => '靴下'])
            ->assertUnauthorized()
            ->assertJsonPath('code', 'unauthenticated');
    }
}
