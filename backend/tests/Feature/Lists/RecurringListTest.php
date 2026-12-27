<?php

namespace Tests\Feature\Lists;

use App\Models\Category;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\PublicListItem;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * F-52・D-286：「くり返し使うリスト」の設定（packing_lists.is_recurring、V-48）。
 * 列は null（選んでいない。カテゴリーの初期設定に従う）・true・false。API は今の設定（is_recurring）と、
 * 利用者が選んだものか（is_recurring_chosen）を返す。普段の間隔（purchase_interval_days）は、オンのリストだけ計算する。
 */
class RecurringListTest extends ListApiTestCase
{
    private const INVALID_MESSAGE = 'くり返し使うリストの設定が正しくありません。もう一度操作してください。';

    private User $owner;

    private User $member;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo(Carbon::parse('2026-12-01 09:00:00'));
        $this->owner = User::factory()->create();
        $this->member = User::factory()->create();
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function listIn(string $category, ?bool $recurring = null): PackingList
    {
        return PackingList::factory()->for($this->owner)->create([
            'category_id' => $this->categoryId($category), 'is_recurring' => $recurring, 'grouping_revision' => 3,
        ]);
    }

    /**
     * 渡した日時（日本時間。古い順）にチェックを付けてきた、チェック済みの項目。
     *
     * @param  list<string>  $times
     */
    private function checked(PackingList $list, string $name, array $times): PackingListItem
    {
        $item = PackingListItem::factory()->for($list)->make(['name' => $name, 'is_checked' => true]);
        $item->forceFill([
            'last_checked_at' => Carbon::parse(end($times)),
            'previous_checked_at' => count($times) > 1 ? Carbon::parse($times[count($times) - 2]) : null,
            'checked_by' => $this->owner->id,
        ])->save();
        foreach ($times as $time) {
            PackingListItemCheck::insert(['packing_list_item_id' => $item->id, 'checked_at' => Carbon::parse($time), 'checked_by' => $this->owner->id]);
        }

        return $item;
    }

    /**
     * API-07 の今の設定と、項目ごとの普段の間隔。
     *
     * @return array{0: bool, 1: bool, 2: array<string, float|int|null>}
     */
    private function shown(PackingList $list, ?User $viewer = null): array
    {
        $data = $this->actingAsUser($viewer ?? $this->owner)->getJson("/api/lists/{$list->id}")->assertOk()->json('data');

        return [$data['is_recurring'], $data['is_recurring_chosen'], array_column($data['items'], 'purchase_interval_days', 'name')];
    }

    private function checkQueries(): int
    {
        return collect(DB::getQueryLog())->filter(fn (array $query) => str_contains($query['query'], 'packing_list_item_checks'))->count();
    }

    public function test_作成で選ばなければ、買い物だけオン・ほかのカテゴリーはオフで、列は空のまま(): void
    {
        foreach (Category::orderBy('sort_order')->get() as $category) {
            $response = $this->actingAsUser($this->owner)
                ->postJson('/api/lists', ['title' => $category->name, 'category_id' => $category->id])
                ->assertCreated()
                ->assertJsonPath('data.is_recurring', $category->name === '買い物')
                ->assertJsonPath('data.is_recurring_chosen', false);

            $this->assertNull(PackingList::findOrFail($response->json('data.id'))->is_recurring, $category->name);
        }
        $this->assertSame(11, PackingList::count());
    }

    public function test_作成で選んだ値は、カテゴリーの初期設定より優先して保存する(): void
    {
        $on = $this->actingAsUser($this->owner)
            ->postJson('/api/lists', ['title' => '家の掃除', 'category_id' => $this->categoryId('その他'), 'is_recurring' => true])
            ->assertCreated()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', true);
        $off = $this->postJson('/api/lists', ['title' => '買い物', 'category_id' => $this->categoryId('買い物'), 'is_recurring' => false])
            ->assertCreated()->assertJsonPath('data.is_recurring', false)->assertJsonPath('data.is_recurring_chosen', true);

        $this->assertTrue(PackingList::findOrFail($on->json('data.id'))->is_recurring);
        $this->assertFalse(PackingList::findOrFail($off->json('data.id'))->is_recurring);
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function invalidValues(): array
    {
        return ['null' => [null], '1' => [1], '0' => [0], '文字' => ['true'], '空文字' => [''], '配列' => [[]]];
    }

    #[DataProvider('invalidValues')]
    public function test_true・false_以外は作成も編集も422で、何も保存しない(mixed $value): void
    {
        $list = $this->listIn('買い物');
        $updatedAt = $list->updated_at;

        $this->actingAsUser($this->owner)
            ->postJson('/api/lists', ['title' => '新しいリスト', 'category_id' => $this->categoryId('買い物'), 'is_recurring' => $value])
            ->assertUnprocessable()->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.is_recurring.0', self::INVALID_MESSAGE);
        $this->patchJson("/api/lists/{$list->id}", ['title' => '変えた名前', 'is_recurring' => $value])
            ->assertUnprocessable()->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.is_recurring.0', self::INVALID_MESSAGE);

        $this->assertSame(1, PackingList::count());
        $list->refresh();
        $this->assertNull($list->is_recurring);
        $this->assertNotSame('変えた名前', $list->title);
        $this->assertTrue($updatedAt->equalTo($list->updated_at));
    }

    public function test_所有者はオン・オフを変えられ、設定だけの変更でも保存する(): void
    {
        $list = $this->listIn('旅行・お泊まり');
        $list->forceFill(['updated_at' => now()->subDay()])->save();
        $before = $list->refresh()->updated_at;

        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$list->id}", ['is_recurring' => true])
            ->assertOk()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', true);
        $this->assertTrue($list->refresh()->is_recurring);
        // リストの編集なので更新日時を新しくする（一覧の並びと、編集画面の作り直しに使う）。中身の版は変えない
        $this->assertTrue($list->updated_at->greaterThan($before));
        $this->assertSame(3, $list->grouping_revision);

        $this->patchJson("/api/lists/{$list->id}", ['is_recurring' => false])
            ->assertOk()->assertJsonPath('data.is_recurring', false)->assertJsonPath('data.is_recurring_chosen', true);
        $this->assertFalse($list->refresh()->is_recurring);
    }

    public function test_設定を送らない編集では、選んでいないリストを選んだことにしない(): void
    {
        $list = $this->listIn('買い物');

        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$list->id}", ['title' => '週末の買い物', 'description' => '駅前'])
            ->assertOk()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', false);

        $this->assertNull($list->refresh()->is_recurring);
    }

    public function test_選んでいないリストは、カテゴリーを変えると初期設定も切り替わる(): void
    {
        $list = $this->listIn('買い物');
        $this->checked($list, '牛乳', ['2026-11-01 09:00', '2026-11-08 09:00', '2026-11-15 09:00']);
        $this->actingAsUser($this->owner);

        $this->patchJson("/api/lists/{$list->id}", ['category_id' => $this->categoryId('旅行・お泊まり')])
            ->assertOk()->assertJsonPath('data.is_recurring', false)->assertJsonPath('data.is_recurring_chosen', false);
        // 普段の間隔の計算も、設定と一緒に切り替わる
        $this->assertEquals([false, false, ['牛乳' => null]], $this->shown($list));

        $this->patchJson("/api/lists/{$list->id}", ['category_id' => $this->categoryId('買い物')])
            ->assertOk()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', false);
        $this->assertEquals([true, false, ['牛乳' => 7]], $this->shown($list));

        $this->assertNull($list->refresh()->is_recurring);
    }

    public function test_今の設定と同じ値でも、送れば選んだことにし、カテゴリーと一緒に送ったときも送った値にする(): void
    {
        $list = $this->listIn('買い物');
        $this->actingAsUser($this->owner);

        // 買い物ははじめからオン。同じオンでも、送られたら選んだ値として保存する
        $this->patchJson("/api/lists/{$list->id}", ['is_recurring' => true])
            ->assertOk()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', true);
        $this->assertTrue($list->refresh()->is_recurring);

        // カテゴリーと一緒に送ったときは、変えた後のカテゴリーの初期設定ではなく、送った値にする
        $other = $this->listIn('旅行・お泊まり');
        $this->patchJson("/api/lists/{$other->id}", ['category_id' => $this->categoryId('買い物'), 'is_recurring' => false])
            ->assertOk()->assertJsonPath('data.category.name', '買い物')
            ->assertJsonPath('data.is_recurring', false)->assertJsonPath('data.is_recurring_chosen', true);
        $this->assertFalse($other->refresh()->is_recurring);
    }

    public function test_自分のリスト一覧には設定を返さない(): void
    {
        $this->listIn('その他', true);

        $body = $this->actingAsUser($this->owner)->getJson('/api/lists')->assertOk()->assertJsonCount(1, 'data')->getContent();

        $this->assertStringNotContainsString('is_recurring', $body);
    }

    public function test_選んだ設定は、カテゴリーを変えても保つ(): void
    {
        $this->actingAsUser($this->owner);

        // 旅行でオン → その他 → オンのまま
        $travel = $this->listIn('旅行・お泊まり');
        $this->patchJson("/api/lists/{$travel->id}", ['is_recurring' => true])->assertOk();
        $this->patchJson("/api/lists/{$travel->id}", ['category_id' => $this->categoryId('その他')])
            ->assertOk()->assertJsonPath('data.is_recurring', true)->assertJsonPath('data.is_recurring_chosen', true);

        // 買い物でオフ → 旅行 → 買い物 → オフのまま
        $shopping = $this->listIn('買い物');
        $this->patchJson("/api/lists/{$shopping->id}", ['is_recurring' => false])->assertOk();
        $this->patchJson("/api/lists/{$shopping->id}", ['category_id' => $this->categoryId('旅行・お泊まり')])
            ->assertOk()->assertJsonPath('data.is_recurring', false);
        $this->patchJson("/api/lists/{$shopping->id}", ['category_id' => $this->categoryId('買い物')])
            ->assertOk()->assertJsonPath('data.is_recurring', false)->assertJsonPath('data.is_recurring_chosen', true);

        $this->assertTrue($travel->refresh()->is_recurring);
        $this->assertFalse($shopping->refresh()->is_recurring);
    }

    public function test_共同編集のメンバーは設定を変えられず、所有者が変えるとメンバーにも同じ設定を返して知らせる(): void
    {
        $list = $this->listIn('その他');
        $list->members()->create(['user_id' => $this->member->id]);
        $this->checked($list, 'シーツの洗濯', ['2026-11-01 09:00', '2026-11-08 09:00', '2026-11-15 09:00']);
        // 所有者の変更の1回だけ、メンバーの画面へ合図を送る
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($list->id, null));

        // D-43・D-119：メンバーには、所有者だけの操作を存在しないリストと同じ404で断る
        $this->actingAsUser($this->member)->patchJson("/api/lists/{$list->id}", ['is_recurring' => true])->assertNotFound();
        $this->assertNull($list->refresh()->is_recurring);
        $this->assertEquals([false, false, ['シーツの洗濯' => null]], $this->shown($list, $this->member));

        $this->actingAsUser($this->owner)->patchJson("/api/lists/{$list->id}", ['is_recurring' => true])->assertOk();

        // メンバーにも同じ設定と、普段の間隔を返す
        $this->assertEquals([true, true, ['シーツの洗濯' => 7]], $this->shown($list, $this->member));
        $this->assertEquals([true, true, ['シーツの洗濯' => 7]], $this->shown($list, $this->owner));
    }

    public function test_買い物以外でもオンなら普段の間隔を計算し、買い物でもオフなら計算せず履歴も読まない(): void
    {
        $times = ['2026-11-01 09:00', '2026-11-08 09:00', '2026-11-15 09:00', '2026-11-22 09:00'];
        $home = $this->listIn('その他', true);
        $this->checked($home, 'シーツの洗濯', $times);
        $shopping = $this->listIn('買い物', false);
        $this->checked($shopping, '牛乳', $times);

        $this->assertEquals([true, true, ['シーツの洗濯' => 7]], $this->shown($home));

        DB::enableQueryLog();
        $this->assertSame([false, true, ['牛乳' => null]], $this->shown($shopping));
        $this->assertSame(0, $this->checkQueries());
    }

    public function test_オフの間もチェックの履歴は残り、オンにすると過去の履歴からすぐ計算する(): void
    {
        $list = $this->listIn('その他');
        $item = $this->checked($list, '歯ブラシの交換', ['2026-10-01 09:00', '2026-10-31 09:00']);
        $item->forceFill(['is_checked' => false])->save();
        $this->actingAsUser($this->owner);

        // オフの間：チェックは今までどおり記録するが、間隔は返さない（計算しない）
        $this->travelTo(Carbon::parse('2026-11-30 09:00:00'));
        $this->patchJson("/api/items/{$item->id}", ['is_checked' => true])
            ->assertOk()->assertJsonPath('data.purchase_interval_days', null);
        $this->assertSame(3, PackingListItemCheck::where('packing_list_item_id', $item->id)->count());
        $this->patchJson("/api/lists/{$list->id}/items/checks", ['item_ids' => [$item->id], 'is_checked' => false])
            ->assertOk()->assertJsonPath('data.0.purchase_interval_days', null);
        $this->assertSame([false, false, ['歯ブラシの交換' => null]], $this->shown($list));

        // オンにすると、オフの間のチェックも入れた履歴ですぐ計算する
        $this->patchJson("/api/lists/{$list->id}", ['is_recurring' => true])->assertOk();
        $this->assertEquals([true, true, ['歯ブラシの交換' => 30]], $this->shown($list));

        // もう一度オフにしても、履歴は消さない
        $this->patchJson("/api/lists/{$list->id}", ['is_recurring' => false])->assertOk();
        $this->assertSame([false, true, ['歯ブラシの交換' => null]], $this->shown($list));
        $this->assertSame(3, PackingListItemCheck::where('packing_list_item_id', $item->id)->count());
        $this->getJson("/api/items/{$item->id}/check-history")->assertOk()->assertJsonCount(3, 'data');
    }

    public function test_チェック・まとめてチェック・履歴の削除の応答も、オンのリストだけ間隔を返す(): void
    {
        $times = ['2026-11-01 09:00', '2026-11-08 09:00', '2026-11-15 09:00', '2026-11-22 09:00'];
        $this->actingAsUser($this->owner);

        foreach ([[true, 7], [false, null]] as [$recurring, $expected]) {
            $list = $this->listIn('仕事・通勤', $recurring);
            $item = $this->checked($list, '週報', $times);
            $item->forceFill(['is_checked' => false])->save();

            // 11/29 のチェックで間隔は 7・7・7・7 のまま
            $this->travelTo(Carbon::parse('2026-11-29 09:00:00'));
            $this->assertEquals($expected, $this->patchJson("/api/items/{$item->id}", ['is_checked' => true])->assertOk()->json('data.purchase_interval_days'));
            $this->assertEquals($expected, $this->patchJson("/api/lists/{$list->id}/items/checks", ['item_ids' => [$item->id], 'is_checked' => false])
                ->assertOk()->json('data.0.purchase_interval_days'));
            $oldest = PackingListItemCheck::where('packing_list_item_id', $item->id)->orderBy('checked_at')->value('id');
            $this->assertEquals($expected, $this->deleteJson("/api/items/{$item->id}/check-history/{$oldest}", ['uncheck' => false])
                ->assertOk()->json('data.purchase_interval_days'));
        }
    }

    public function test_オフにした後の古い画面からの「追加」は、今までどおり項目を戻す(): void
    {
        $list = $this->listIn('買い物', false);
        $milk = $this->checked($list, '牛乳', ['2026-11-01 09:00', '2026-11-08 09:00']);

        $this->actingAsUser($this->owner)->postJson("/api/lists/{$list->id}/items/bulk", [
            'saved_item_ids' => [], 'item_ids' => [$milk->id], 'base_revision' => 3,
        ])->assertCreated()->assertJsonPath('data.reused_items.0.id', $milk->id);

        $this->assertFalse($milk->refresh()->is_checked);
    }

    public function test_自分の複製は選んだ値も選んでいない状態もそのまま引き継ぎ、メンバーの複製も同じ(): void
    {
        foreach ([null, true, false] as $recurring) {
            $list = $this->listIn('その他', $recurring);
            $list->members()->create(['user_id' => $this->member->id]);

            foreach ([$this->owner, $this->member] as $user) {
                $response = $this->actingAsUser($user)->postJson("/api/lists/{$list->id}/duplicate", ['title' => '写し'])
                    ->assertCreated()
                    ->assertJsonPath('data.is_recurring', $recurring === true)
                    ->assertJsonPath('data.is_recurring_chosen', $recurring !== null);

                $copy = PackingList::findOrFail($response->json('data.id'));
                $this->assertSame($recurring, $copy->is_recurring);
                $this->assertSame($user->id, $copy->user_id);
            }
        }
    }

    public function test_公開リスト・リンクからのコピーは、元の設定を写さずカテゴリーの初期設定で始める(): void
    {
        // 元は「その他」でオン、「買い物」でオフ。コピーは選んでいない状態（その他はオフ、買い物はオン）
        foreach ([['その他', true, false], ['買い物', false, true]] as $index => [$category, $recurring, $expected]) {
            $source = $this->listIn($category, $recurring);
            PackingListItem::factory()->for($source)->create();
            $source->forceFill(['share_token' => str_repeat((string) $index, 32)])->save();
            $this->publish($source);

            $responses = [
                $this->actingAsUser($this->member)->postJson("/api/public/lists/{$this->publicId($source)}/copy"),
                $this->postJson("/api/shared/lists/{$source->share_token}/copy"),
            ];
            foreach ($responses as $response) {
                $response->assertCreated()->assertJsonPath('data.is_recurring', $expected)->assertJsonPath('data.is_recurring_chosen', false);
                $this->assertNull(PackingList::findOrFail($response->json('data.id'))->is_recurring);
            }
        }
    }

    public function test_項目のコピー・移動で作る新しいリストは、元の設定を写さずカテゴリーの初期設定で始める(): void
    {
        // カテゴリーは元のリストと同じになる（D-118）ので、その他はオフ・買い物はオンで始まる。メンバーが作るときも同じ
        foreach ([['その他', true, false], ['買い物', false, true], ['買い物', null, true]] as [$category, $recurring, $expected]) {
            foreach (['copy', 'move'] as $action) {
                foreach ([$this->owner, $this->member] as $user) {
                    $source = $this->listIn($category, $recurring);
                    $source->members()->create(['user_id' => $this->member->id]);
                    $item = $this->checked($source, '歯ブラシの交換', ['2026-10-01 09:00', '2026-10-31 09:00', '2026-11-30 09:00']);

                    $response = $this->actingAsUser($user)->postJson("/api/lists/{$source->id}/items/{$action}", [
                        'item_ids' => [$item->id], 'destination_list_id' => null, 'new_list_title' => '新しいリスト',
                    ])->assertSuccessful();

                    $created = PackingList::findOrFail($response->json('data.list.id'));
                    $this->assertNull($created->is_recurring, "{$category}・{$action}");
                    $this->assertSame($user->id, $created->user_id);
                    [$shown, $chosen, $intervals] = $this->shown($created, $user);
                    $this->assertSame([$expected, false], [$shown, $chosen], "{$category}・{$action}");
                    // 移動では履歴も一緒に動くので、初期設定がオンなら新しいリストでもすぐ間隔を計算する。コピーは履歴を写さない
                    $this->assertEquals(['歯ブラシの交換' => $action === 'move' && $expected ? 30 : null], $intervals, "{$category}・{$action}");
                    $this->assertSame($action === 'move' ? 3 : 0, PackingListItemCheck::whereIn('packing_list_item_id', $created->items()->pluck('id'))->count());
                    // 元のリストの設定は変えない
                    $this->assertSame($recurring, $source->refresh()->is_recurring);
                }
            }
        }
    }

    public function test_既存のリストへのコピー・移動・取り込みでは、移動先の設定を変えない(): void
    {
        // 元はオン。移動先は、選んでいない・オン・オフのどれでも、カテゴリーが違っても元の設定に変わらない
        $source = $this->listIn('その他', true);
        $source->forceFill(['share_token' => str_repeat('d', 32)])->save();
        $items = PackingListItem::factory()->count(12)->for($source)->create();
        $this->publish($source);
        $publicItemId = PublicListItem::where('public_list_id', $this->publicId($source))->value('id');
        $this->actingAsUser($this->owner);

        foreach ([['旅行・お泊まり', null], ['旅行・お泊まり', false], ['買い物', null], ['買い物', false]] as [$category, $recurring]) {
            $destination = $this->listIn($category, $recurring);
            $to = ['destination_list_id' => $destination->id, 'new_list_title' => null];

            $this->postJson("/api/lists/{$source->id}/items/copy", ['item_ids' => [$items->pop()->id], ...$to])->assertSuccessful();
            $this->postJson("/api/lists/{$source->id}/items/move", ['item_ids' => [$items->pop()->id], ...$to])->assertSuccessful();
            $this->postJson("/api/public/lists/{$this->publicId($source)}/items/import", ['item_ids' => [$publicItemId], ...$to])->assertSuccessful();
            $this->postJson("/api/shared/lists/{$source->share_token}/items/import", ['item_ids' => [$items->last()->id], ...$to])->assertSuccessful();

            $this->assertSame(4, $destination->items()->count());
            $this->assertSame($recurring, $destination->refresh()->is_recurring, $category);
        }
        $this->assertTrue($source->refresh()->is_recurring);
    }

    public function test_公開リスト・リンクからの取り込みで作る新しいリストは、元の設定を写さない(): void
    {
        $source = $this->listIn('その他', true);
        $item = PackingListItem::factory()->for($source)->create(['name' => '寝袋']);
        $source->forceFill(['share_token' => str_repeat('i', 32)])->save();
        $this->publish($source);
        $publicItemId = PublicListItem::where('public_list_id', $this->publicId($source))->value('id');

        $responses = [
            $this->actingAsUser($this->member)->postJson("/api/public/lists/{$this->publicId($source)}/items/import", [
                'item_ids' => [$publicItemId], 'destination_list_id' => null, 'new_list_title' => '取り込み',
            ]),
            $this->postJson("/api/shared/lists/{$source->share_token}/items/import", [
                'item_ids' => [$item->id], 'destination_list_id' => null, 'new_list_title' => '取り込み',
            ]),
        ];
        foreach ($responses as $response) {
            $created = PackingList::findOrFail($response->assertCreated()->json('data.list.id'));
            $this->assertNull($created->is_recurring);
            $this->assertFalse($created->isRecurring());
            $this->assertSame($this->member->id, $created->user_id);
        }
    }

    public function test_公開リスト・限定公開のリンクには設定を返さない(): void
    {
        $source = $this->listIn('その他', true);
        $this->checked($source, 'シーツの洗濯', ['2026-11-01 09:00', '2026-11-08 09:00', '2026-11-15 09:00']);
        $source->forceFill(['share_token' => str_repeat('s', 32)])->save();
        $this->publish($source);

        $paths = ['/api/public/lists', "/api/public/lists/{$this->publicId($source)}", "/api/shared/lists/{$source->share_token}"];
        foreach ($paths as $path) {
            $body = $this->getJson($path)->assertOk()->getContent();

            $this->assertStringNotContainsString('is_recurring', $body, $path);
            $this->assertStringNotContainsString('purchase_interval_days', $body, $path);
        }
    }

    public function test_カテゴリー一覧は「くり返し使うリスト」の初期設定を返し、オンは買い物だけ(): void
    {
        $defaults = array_column($this->getJson('/api/categories')->assertOk()->json('data'), 'is_recurring_default', 'name');

        $this->assertCount(11, $defaults);
        $this->assertSame(['買い物' => true], array_filter($defaults));
    }
}
