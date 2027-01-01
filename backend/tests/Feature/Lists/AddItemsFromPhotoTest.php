<?php

namespace Tests\Feature\Lists;

use App\Models\AiRequest;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Facades\Event;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;

/**
 * API-101 写真から読み取って選んだ項目を、今あるリストへ足す（F-53、D-307・D-308、V-52）。
 */
class AddItemsFromPhotoTest extends ListApiTestCase
{
    private User $user;

    private User $family;

    /** くり返し使うリスト（買い物は初めからオン、D-286） */
    private PackingList $list;

    /** 表示しているグループ */
    private PackingListGroup $food;

    /** 隠したグループ */
    private PackingListGroup $baby;

    /** チェック済み */
    private PackingListItem $milk;

    /** 未チェック */
    private PackingListItem $rice;

    /** 個別に隠した、チェック済み */
    private PackingListItem $salt;

    /** 隠したグループの中の、チェック済み */
    private PackingListItem $diaper;

    /** 隠したグループの中の、未チェック */
    private PackingListItem $wipes;

    /** 隠したグループの中の、もともと個別にも隠した項目 */
    private PackingListItem $milkPowder;

    private AiRequest $reading;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->family = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'category_id' => $this->categoryId('買い物'),
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
        $this->list->members()->create(['user_id' => $this->family->id]);
        $this->food = PackingListGroup::factory()->for($this->list)->create(['name' => '食品', 'sort_order' => 0]);
        $this->baby = PackingListGroup::factory()->for($this->list)->create(['name' => '赤ちゃん用品', 'sort_order' => 1, 'is_hidden' => true]);
        $this->milk = $this->item('牛乳', 3, ['group_id' => $this->food->id, 'memo' => '2本', 'is_checked' => true]);
        $this->rice = $this->item('米', 5, ['group_id' => $this->food->id]);
        $this->salt = $this->item('塩', 7, ['is_checked' => true, 'is_hidden' => true]);
        $this->diaper = $this->item('おむつ', 10, ['group_id' => $this->baby->id, 'is_checked' => true]);
        $this->wipes = $this->item('おしりふき', 20, ['group_id' => $this->baby->id]);
        $this->milkPowder = $this->item('粉ミルク', 40, ['group_id' => $this->baby->id, 'is_hidden' => true]);
        $this->reading = AiRequest::factory()->for($this->user)->create();
    }

    /**
     * 前に一度チェックした項目。
     *
     * @param  array<string, mixed>  $attributes
     */
    private function item(string $name, int $daysAgo, array $attributes): PackingListItem
    {
        $item = PackingListItem::factory()->for($this->list)->create([
            'name' => $name,
            'sort_order' => $this->list->items()->count() + 1,
            ...$attributes,
        ]);
        $item->forceFill(['last_checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->family->id])->save();
        PackingListItemCheck::insert([
            'packing_list_item_id' => $item->id, 'checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->family->id,
        ]);

        return $item->fresh();
    }

    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @return list<array{name: string}>
     */
    private static function names(string ...$names): array
    {
        return array_map(fn (string $name) => ['name' => $name], array_values($names));
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function add(array $body = [], ?User $user = null, ?PackingList $list = null): TestResponse
    {
        $user ??= $this->user;

        return $this->actingAsUser($user)->postJson('/api/lists/'.($list ?? $this->list)->id.'/items/from-photo', [
            'reading_id' => $this->reading->id,
            'items' => [],
            'groups' => [],
            ...$body,
        ]);
    }

    /**
     * 今ある項目を使う分。画面が見ていた前回のチェックも添える（D-280）。
     *
     * @param  list<PackingListItem>  $items
     * @param  list<PackingListItem>  $unhide
     * @return array<string, mixed>
     */
    private static function reuse(array $items, array $unhide = []): array
    {
        return [
            'item_ids' => array_column($items, 'id'),
            'item_last_checked_ats' => array_map(fn (PackingListItem $item) => $item->last_checked_at?->toJSON(), $items),
            'unhide_item_ids' => array_column($unhide, 'id'),
        ];
    }

    /**
     * 画面に出ている（隠れていない）項目の名前。
     *
     * @return list<string>
     */
    private function shown(): array
    {
        return $this->list->items()->shown()->orderBy('sort_order')->pluck('name')->all();
    }

    /**
     * リストの中身のすべて（何も変えないことを確かめる）。
     *
     * @return array<string, mixed>
     */
    private function snapshot(): array
    {
        return [
            'list' => $this->list->fresh()->getRawOriginal(),
            'groups' => $this->list->groups()->orderBy('id')->get()->map->getRawOriginal()->all(),
            'items' => $this->list->items()->withTrashed()->orderBy('id')->get()->map->getRawOriginal()->all(),
            'checks' => PackingListItemCheck::orderBy('id')->get()->map->getRawOriginal()->all(),
        ];
    }

    public function test_新しい項目をメモごと足し、同じ名前のグループの最後か、新しいグループに入れる(): void
    {
        $response = $this->add([
            'items' => [['name' => 'ラップ', 'memo' => "30cm\r\n2本"], ['name' => ' 乾電池 ']],
            'groups' => [
                ['name' => '食品', 'items' => [['name' => '卵', 'memo' => ' '], ['name' => '牛乳', 'memo' => '1本']]],
                ['name' => '掃除用品', 'items' => self::names('スポンジ')],
            ],
        ])->assertCreated();

        $list = $this->list->fresh();
        $cleaning = $list->groups()->where('name', '掃除用品')->sole();
        $this->assertSame(2, $cleaning->sort_order);
        $added = $list->items()->where('sort_order', '>', 6)->orderBy('sort_order')->get();
        $this->assertSame(
            [
                ['ラップ', "30cm\n2本", null, 7],
                ['乾電池', null, null, 8],
                ['卵', null, $this->food->id, 9],
                ['牛乳', '1本', $this->food->id, 10],
                ['スポンジ', null, $cleaning->id, 11],
            ],
            $added->map(fn (PackingListItem $item) => [$item->name, $item->memo, $item->group_id, $item->sort_order])->all(),
        );
        foreach ($added as $item) {
            $this->assertFalse($item->is_checked);
            $this->assertNull($item->last_checked_at);
            $this->assertSame($this->user->id, $item->edited_by);
        }

        // API-34 と同じ形で返す
        $this->assertSame(
            ['grouping_revision', 'groups', 'items', 'unchecked_items', 'reused_items', 'reopened_groups', 'hidden_item_ids'],
            array_keys($response->json('data')),
        );
        $response->assertJsonPath('data.grouping_revision', 4)
            ->assertJsonPath('data.groups.*.id', [$cleaning->id])
            ->assertJsonPath('data.items.*.id', $added->pluck('id')->all())
            ->assertJsonPath('data.items.0.edited_by', $this->memberNames($this->user, $this->family)[0])
            ->assertJsonPath('data.unchecked_items', [])
            ->assertJsonPath('data.reused_items', [])
            ->assertJsonPath('data.reopened_groups', [])
            ->assertJsonPath('data.hidden_item_ids', []);
        // D-24・D-59：構造の変更なので、版を1つ進めて一覧の上に戻す
        $this->assertSame(4, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isAfter(now()->subMinute()));
        // D-308：読み取りの記録に残す。D-97：足した件数で数える
        $reading = $this->reading->fresh();
        $this->assertSame($list->id, $reading->packing_list_id);
        $this->assertNotNull($reading->registered_at);
        $this->assertSame(5, $this->itemAdditions($this->user));
    }

    public function test_今ある項目だけを使うと、チェックを外し、名前・メモ・グループ・順番・履歴・版は変えない(): void
    {
        $before = $this->snapshot();

        $this->add(self::reuse([$this->milk]))
            ->assertCreated()
            ->assertJsonPath('data.grouping_revision', 3)
            ->assertJsonPath('data.groups', [])
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.unchecked_items.0.id', $this->milk->id)
            ->assertJsonPath('data.unchecked_items.0.is_checked', false)
            ->assertJsonPath('data.unchecked_items.0.last_checked_at', $this->milk->last_checked_at->toJSON())
            ->assertJsonPath('data.reused_items', [['id' => $this->milk->id, 'was_checked' => true, 'was_hidden' => false]]);

        $after = $this->snapshot();
        $changed = array_diff_assoc($after['items'][0], $before['items'][0]);
        unset($changed['updated_at']);
        $this->assertEqualsCanonicalizing(['is_checked', 'edited_by'], array_keys($changed));
        $this->assertSame(array_slice($before['items'], 1), array_slice($after['items'], 1));
        $this->assertSame([$before['list'], $before['groups'], $before['checks']], [$after['list'], $after['groups'], $after['checks']]);
        // D-97：今ある項目を使う分は数えない
        $this->assertSame(0, $this->itemAdditions($this->user));
        $this->assertSame($this->list->id, $this->reading->fresh()->packing_list_id);
    }

    public function test_同じ項目を、今ある1件は使い直し、足りない分は新しく足す(): void
    {
        // D-307：写真の「朝食」と「夕食」の牛乳を両方選んだとき。名前は比べず、画面が分けた分のとおりに行う
        $this->add([
            ...self::reuse([$this->milk]),
            'groups' => [['name' => '夕食', 'items' => [['name' => '牛乳', 'memo' => '2本']]]],
        ])->assertCreated()
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.reused_items.*.id', [$this->milk->id]);

        $milks = $this->list->items()->where('name', '牛乳')->orderBy('id')->get();
        $this->assertSame([false, false], $milks->pluck('is_checked')->all());
        $this->assertSame([$this->food->id, $this->list->groups()->where('name', '夕食')->value('id')], $milks->pluck('group_id')->all());
        // 前からある項目の履歴は残り、新しい項目には付かない
        $this->assertTrue($milks[0]->last_checked_at->equalTo($this->milk->last_checked_at));
        $this->assertSame(1, PackingListItemCheck::where('packing_list_item_id', $milks[0]->id)->count());
        $this->assertNull($milks[1]->last_checked_at);
        $this->assertSame(1, $this->itemAdditions($this->user));
    }

    public function test_同じ名前とメモの今ある項目が2つあれば、2つとも使える(): void
    {
        $second = $this->item('牛乳', 1, ['memo' => '2本', 'is_checked' => true]);

        $this->add(self::reuse([$second, $this->milk]))->assertCreated()
            ->assertJsonPath('data.reused_items.*.id', [$second->id, $this->milk->id]);

        $this->assertSame(0, $this->list->items()->where('name', '牛乳')->where('is_checked', true)->count());
        $this->assertSame(2, $this->list->items()->where('name', '牛乳')->count());
    }

    public function test_くり返し使うリストがオフなら、見えている項目を変えず、隠した項目は再表示して使う(): void
    {
        // D-307：確かめている間に、所有者が設定をオフにした
        $this->list->forceFill(['is_recurring' => false])->save();

        $response = $this->add([
            ...self::reuse([$this->milk, $this->salt], [$this->salt]),
            'items' => self::names('卵'),
        ])->assertCreated();

        // 変えなかった項目も、チェック済みのまま返す（画面が「購入済み」と知らせる）。代わりの項目は足さない
        $response->assertJsonPath('data.unchecked_items.*.id', [$this->milk->id, $this->salt->id])
            ->assertJsonPath('data.unchecked_items.*.is_checked', [true, false])
            ->assertJsonPath('data.reused_items', [['id' => $this->salt->id, 'was_checked' => true, 'was_hidden' => true]])
            ->assertJsonPath('data.hidden_item_ids', [])
            ->assertJsonPath('data.items.*.name', ['卵']);
        $this->assertTrue($this->milk->fresh()->is_checked);
        $this->assertSame(1, $this->list->items()->where('name', '牛乳')->count());
        $this->assertSame(['牛乳', '米', '塩', '卵'], $this->shown());
    }

    public function test_一括追加は、くり返し使うリストの設定を見ない(): void
    {
        $this->list->forceFill(['is_recurring' => false])->save();

        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [], 'base_revision' => 0, ...self::reuse([$this->milk]),
        ])->assertCreated()->assertJsonPath('data.reused_items.0.id', $this->milk->id);

        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    public function test_隠したグループと同じ名前のグループに足すと、グループを再表示し、足した項目だけを見せる(): void
    {
        $this->baby->forceFill(['is_checked' => true])->save();

        $response = $this->add(['groups' => [['name' => '赤ちゃん用品', 'items' => self::names('よだれかけ', '綿棒')]]])
            ->assertCreated()
            ->assertJsonPath('data.groups', [])
            ->assertJsonPath('data.items.*.group_id', [$this->baby->id, $this->baby->id])
            ->assertJsonPath('data.items.*.is_hidden', [false, false])
            // もともと個別に隠していた粉ミルクは入れない（D-293 と同じ）
            ->assertJsonPath('data.reopened_groups', [[
                'id' => $this->baby->id, 'was_checked' => true, 'item_ids' => [$this->diaper->id, $this->wipes->id],
            ]]);

        $this->assertSame(['牛乳', '米', 'よだれかけ', '綿棒'], $this->shown());
        $group = $this->baby->fresh();
        $this->assertFalse($group->is_hidden);
        // D-106：項目が入ったので、空のグループのチェックは外れる
        $this->assertFalse($group->is_checked);
        foreach ([$this->diaper, $this->wipes, $this->milkPowder] as $item) {
            $hidden = $item->fresh();
            $this->assertTrue($hidden->is_hidden);
            $this->assertSame($item->is_checked, $hidden->is_checked);
        }
        $this->assertCount(2, $response->json('data.items'));
    }

    public function test_グループ名は完全一致で比べ、名前の違う隠したグループは再表示しない(): void
    {
        // V-14：照合順序では同じになる文字（半角の空白の有無など）でも、別のグループとして作る
        $this->add(['groups' => [['name' => '赤ちゃん 用品', 'items' => self::names('綿棒')]], 'items' => self::names('赤ちゃん用品')])
            ->assertCreated()
            ->assertJsonPath('data.groups.*.name', ['赤ちゃん 用品'])
            ->assertJsonPath('data.reopened_groups', []);

        $this->assertTrue($this->baby->fresh()->is_hidden);
    }

    public function test_隠したグループの中の項目を使いながら、同じ名前のグループに新しい項目も足せる(): void
    {
        $response = $this->add([
            ...self::reuse([$this->diaper], [$this->diaper]),
            'groups' => [['name' => '赤ちゃん用品', 'items' => self::names('綿棒')]],
        ])->assertCreated()
            ->assertJsonPath('data.reused_items', [['id' => $this->diaper->id, 'was_checked' => true, 'was_hidden' => true]])
            ->assertJsonPath('data.unchecked_items.0.is_hidden', false)
            // 再表示するのは1回だけ
            ->assertJsonPath('data.reopened_groups', [[
                'id' => $this->baby->id, 'was_checked' => false, 'item_ids' => [$this->diaper->id, $this->wipes->id],
            ]]);
        $this->assertSame(['牛乳', '米', 'おむつ', '綿棒'], $this->shown());

        // D-271・D-293：使い直した項目だけを元に戻す。足した項目が見えているので、グループは隠さない
        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->diaper->id}", [
            'is_checked' => true, 'is_hidden' => true, 'undo_reuse' => true,
            'reopened_group' => $response->json('data.reopened_groups.0'),
        ])->assertOk()->assertJsonPath('data.is_group_hidden', false);
        $this->assertSame(['牛乳', '米', '綿棒'], $this->shown());
        $this->assertTrue($this->diaper->fresh()->last_checked_at->equalTo($this->diaper->last_checked_at));
    }

    public function test_確かめている間にグループが再表示されたら、前からある項目を隠さない(): void
    {
        $this->baby->forceFill(['is_hidden' => false])->save();

        $this->add(['groups' => [['name' => '赤ちゃん用品', 'items' => self::names('綿棒')]]])
            ->assertCreated()
            ->assertJsonPath('data.reopened_groups', []);

        $this->assertSame(['牛乳', '米', 'おむつ', 'おしりふき', '綿棒'], $this->shown());
    }

    public function test_確かめている間にグループが消えたら、同じ名前のグループを作る(): void
    {
        $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk-delete", [
            'item_ids' => [$this->milk->id, $this->rice->id], 'group_ids' => [$this->food->id],
        ])->assertSuccessful();

        $this->add(['groups' => [['name' => '食品', 'items' => self::names('卵')]]])
            ->assertCreated()
            ->assertJsonPath('data.groups.*.name', ['食品']);

        $this->assertSame(['卵'], $this->shown());
    }

    public function test_見た後に買われた・隠された項目は使わず、ほかの項目だけを足す(): void
    {
        $seen = self::reuse([$this->milk, $this->rice], []);
        // 牛乳はほかのメンバーが買い、米はグループごと隠した
        $this->milk->forceFill(['last_checked_at' => now()])->save();
        $this->food->forceFill(['is_hidden' => true])->save();

        $response = $this->add([...$seen, 'groups' => [['name' => '食品', 'items' => self::names('卵')]]])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [])
            ->assertJsonPath('data.hidden_item_ids', [$this->rice->id])
            ->assertJsonPath('data.items.*.name', ['卵'])
            // 卵を足すために食品を再表示したので、使わなかった項目は個別に隠れた状態で返す
            ->assertJsonPath('data.unchecked_items.*.id', [$this->milk->id, $this->rice->id])
            ->assertJsonPath('data.unchecked_items.*.is_hidden', [true, true])
            ->assertJsonPath('data.unchecked_items.*.is_checked', [true, false]);

        $this->assertSame([$this->food->id], array_column($response->json('data.reopened_groups'), 'id'));
        $this->assertSame(['卵'], $this->shown());
        $this->assertSame(1, $this->list->items()->where('name', '牛乳')->count());
    }

    public function test_同じ読み取りの送り直しでは何も変えず、200で空の結果を返す(): void
    {
        $body = [...self::reuse([$this->milk]), 'items' => self::names('卵')];
        $this->useItemAdditions($this->user, 999);
        $this->add($body)->assertCreated();
        // 送り直す前に、ほかの人がまた買っていても戻さない
        $this->milk->forceFill(['is_checked' => true, 'last_checked_at' => now()])->save();
        $before = $this->snapshot();

        $this->add($body)->assertOk()->assertExactJson(['data' => [
            'grouping_revision' => 4, 'groups' => [], 'items' => [], 'unchecked_items' => [],
            'reused_items' => [], 'reopened_groups' => [], 'hidden_item_ids' => [],
        ]]);

        $this->assertSame($before, $this->snapshot());
        // D-97：上限に達していても送り直しは断らず、数えない
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_新しいリストに登録した読み取りでは、もう足せない(): void
    {
        $this->actingAsUser($this->user)->postJson('/api/lists/with-items', [
            'reading_id' => $this->reading->id, 'title' => '遠足', 'category_id' => $this->categoryId('買い物'),
            'items' => self::names('水筒'), 'groups' => [],
        ])->assertCreated();
        $before = $this->snapshot();

        $this->add(['items' => self::names('水筒')])->assertOk()->assertJsonPath('data.items', []);

        $this->assertSame($before, $this->snapshot());
    }

    public function test_ほかの人の読み取り・存在しない番号は404で、何も変えない(): void
    {
        $others = AiRequest::factory()->for($this->family)->create();
        $before = $this->snapshot();

        foreach ([$others->id, 999999] as $readingId) {
            $this->add(['reading_id' => $readingId, 'items' => self::names('卵')])
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }

        $this->assertSame($before, $this->snapshot());
        $this->assertNull($others->fresh()->registered_at);
    }

    public function test_メンバーも足せてほかの人へ配信し、見られないリストは404(): void
    {
        $stranger = User::factory()->create();
        $before = $this->snapshot();
        $this->add(['reading_id' => AiRequest::factory()->for($stranger)->create()->id, 'items' => self::names('卵')], $stranger)
            ->assertNotFound()
            ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        $this->assertSame($before, $this->snapshot());

        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($this->list->id, null));
        $this->add(['reading_id' => AiRequest::factory()->for($this->family)->create()->id, 'items' => self::names('卵')], $this->family)
            ->assertCreated();

        $this->assertSame($this->family->id, $this->list->items()->where('name', '卵')->value('edited_by'));
        // D-119：足した本人の件数に数える
        $this->assertSame([0, 1], [$this->itemAdditions($this->user), $this->itemAdditions($this->family)]);
    }

    public function test_ログインしていない・メール認証の前は使えない(): void
    {
        $this->postJson("/api/lists/{$this->list->id}/items/from-photo", [])->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');

        $this->add(['items' => self::names('卵')], User::factory()->unverified()->create())
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');
    }

    public function test_グループは今あるものと合わせて20個までで、超えるときは何も変えない(): void
    {
        PackingListGroup::factory()->count(17)->for($this->list)
            ->sequence(fn ($sequence) => ['name' => 'G'.$sequence->index, 'sort_order' => $sequence->index + 2])->create();
        $before = $this->snapshot();
        $group = fn (string $name) => ['name' => $name, 'items' => self::names('卵')];

        // 19個のリストに新しい2つ。今ある項目を使う分も、隠したグループの再表示も行わない
        $this->add([...self::reuse([$this->milk]), 'groups' => [$group('赤ちゃん用品'), $group('新しい1'), $group('新しい2')]])
            ->assertUnprocessable()
            ->assertExactJson([
                'message' => '入力内容を確認してください。', 'code' => 'validation_error',
                'errors' => ['_form' => ['グループは20個までです。']],
            ]);
        $this->assertSame($before, $this->snapshot());
        $this->assertNull($this->reading->fresh()->registered_at);
        $this->assertSame(0, $this->itemAdditions($this->user));

        $this->add([...self::reuse([$this->milk]), 'groups' => [$group('赤ちゃん用品'), $group('新しい1')]])->assertCreated();
        $this->assertSame(20, $this->list->groups()->count());
    }

    public function test_2000件を超えるなら422_item_limit_reachedで何も変えず、今ある項目だけなら使える(): void
    {
        $this->fillItems($this->list, 1993);
        $this->add(['items' => self::names('卵', '豆腐')])
            ->assertUnprocessable()
            ->assertExactJson(['message' => '1つのリストに入れられる項目は2,000件までです。', 'code' => 'item_limit_reached']);
        $this->assertSame(1999, $this->list->items()->count());
        $this->assertSame(0, $this->itemAdditions($this->user));

        $this->add(['items' => self::names('卵')])->assertCreated();
        $this->assertSame(2000, $this->list->items()->count());

        // D-97：今ある項目を使う分は増えないので、いっぱいのリストでも使える
        $this->add(['reading_id' => AiRequest::factory()->for($this->user)->create()->id, ...self::reuse([$this->milk])])
            ->assertCreated()->assertJsonPath('data.reused_items.0.id', $this->milk->id);
    }

    public function test_新しい項目の件数で数え、1時間に1000件を超えるなら429で何も変えない(): void
    {
        $this->useItemAdditions($this->user, 999);
        $before = $this->snapshot();

        $this->add([...self::reuse([$this->milk]), 'items' => self::names('卵', '豆腐')])
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests')
            ->assertJsonStructure(['message', 'code', 'retry_after']);
        $this->assertSame($before, $this->snapshot());
        $this->assertSame(999, $this->itemAdditions($this->user));

        $this->add([...self::reuse([$this->milk, $this->salt], [$this->salt]), 'items' => self::names('卵')])->assertCreated();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_途中で失敗したら何も変えず、同じ読み取りで送り直せる(): void
    {
        $fail = true;
        Event::listen('eloquent.updating: '.AiRequest::class, function () use (&$fail) {
            if ($fail) {
                throw new RuntimeException('テスト用の失敗');
            }
        });
        $body = [
            ...self::reuse([$this->milk]),
            'groups' => [['name' => '赤ちゃん用品', 'items' => self::names('綿棒')]],
        ];
        $before = $this->snapshot();

        $this->add($body)->assertServerError()->assertJsonPath('code', 'server_error');
        $this->assertSame($before, $this->snapshot());
        $this->assertSame(0, $this->itemAdditions($this->user));

        $fail = false;
        $this->add($body)->assertCreated();
        $this->assertSame(['牛乳', '米', '綿棒'], $this->shown());
    }

    public function test_このリストにない項目が混ざっていたら422で、何も変えない(): void
    {
        $other = PackingListItem::factory()->for(PackingList::factory()->for($this->user)->create())->create();
        $deleted = $this->item('消した項目', 1, ['is_checked' => true]);
        $deleted->delete();
        $before = $this->snapshot();

        foreach ([$other, $deleted] as $item) {
            $this->add([...self::reuse([$this->milk, $item]), 'items' => self::names('卵')])
                ->assertUnprocessable()
                ->assertJsonPath('errors', ['item_ids' => ['追加する項目を選び直してください。']]);
        }

        $this->assertSame($before, $this->snapshot());
        $this->assertNull($this->reading->fresh()->registered_at);
    }

    public function test_新しい項目は200件まで、今ある項目と合わせて送れる(): void
    {
        $this->add([...self::reuse([$this->milk]), 'items' => array_fill(0, 200, ['name' => '卵'])])
            ->assertCreated()->assertJsonCount(200, 'data.items');

        $this->assertSame(200, $this->itemAdditions($this->user));
    }

    /**
     * 入力と、返るはずのエラーのすべて（項目 => 文）。項目名・メモ・グループ名の細かい境界は、同じ条件を使う
     * API-100（CreateListWithItemsTest）、今ある項目の形は API-34（UsualShoppingTest など）で確かめる。
     *
     * @return array<string, array{array<string, mixed>, array<string, string>}>
     */
    public static function invalidInputs(): array
    {
        $invalid = '追加する項目の情報が正しくありません。もう一度読み取ってください。';
        $choose = '追加する項目を選び直してください。';
        $undefined = 'この項目は送信できません。';
        $group = ['name' => '朝食', 'items' => self::names('卵')];

        return [
            '何も選んでいない' => [[], ['items' => '追加する項目を1件以上選択してください。']],
            '何も選んでいない（今ある項目が空の配列）' => [['item_ids' => []], ['items' => '追加する項目を1件以上選択してください。']],
            '何も選んでいない（今ある項目がnull）' => [['item_ids' => null], ['items' => '追加する項目を1件以上選択してください。']],
            '新しい項目が201件' => [['items' => array_fill(0, 200, ['name' => '卵']), 'groups' => [$group], 'item_ids' => [1]], ['items' => '一度に追加できるのは200件までです。']],
            '新しいグループが21個' => [
                ['groups' => array_map(fn (int $number) => ['name' => 'G'.$number, 'items' => self::names('卵')], range(1, 21))],
                ['_form' => 'グループは20個までです。'],
            ],
            '読み取りの番号がnull' => [['reading_id' => null, 'items' => self::names('卵')], ['reading_id' => $invalid]],
            '読み取りの番号が数字の文字列' => [['reading_id' => '1', 'items' => self::names('卵')], ['reading_id' => $invalid]],
            'itemsがnull' => [['items' => null, 'item_ids' => [1]], ['items' => $invalid]],
            'groupsがnull' => [['groups' => null, 'item_ids' => [1]], ['groups' => $invalid]],
            '項目名が空' => [['items' => self::names('')], ['items.0.name' => '項目名を入力してください。']],
            'メモが201文字' => [['items' => [['name' => '卵', 'memo' => str_repeat('あ', 201)]]], ['items.0.memo' => 'メモは200文字以内で入力してください。']],
            '中の項目がないグループ' => [['groups' => [['name' => '朝食', 'items' => []]], 'item_ids' => [1]], ['groups.0.items' => $invalid]],
            '送る中のグループ名が同じ' => [['groups' => [$group, $group]], ['groups.0.name' => '同じ名前のグループがあります。', 'groups.1.name' => '同じ名前のグループがあります。']],
            'グループ名が「未分類」' => [['groups' => [['name' => '未分類', 'items' => self::names('卵')]]], ['groups.0.name' => 'このグループ名は使用できません。']],
            '新しい項目のチェック' => [['items' => [['name' => '卵', 'is_checked' => true]]], ['items.0.is_checked' => $undefined]],

            '今ある項目の番号が同じ' => [['item_ids' => [1, 1]], ['item_ids.0' => $choose, 'item_ids.1' => $choose]],
            '今ある項目の番号が文字列' => [['item_ids' => ['1']], ['item_ids.0' => $choose]],
            '今ある項目が配列でない' => [['item_ids' => 1], ['item_ids' => $choose]],
            '見ていた日時の数が違う' => [['item_ids' => [1], 'item_last_checked_ats' => []], ['item_last_checked_ats' => $choose]],
            '見ていた日時の形が違う' => [['item_ids' => [1], 'item_last_checked_ats' => ['2027-01-01']], ['item_last_checked_ats.0' => $choose]],
            '再表示する項目を選んでいない' => [['item_ids' => [1], 'unhide_item_ids' => [2]], ['unhide_item_ids' => $choose]],

            // 版は使わない（グループは保存するときに名前で探す）
            '版' => [['items' => self::names('卵'), 'base_revision' => 3], ['base_revision' => $undefined]],
            'お気に入りの番号' => [['items' => self::names('卵'), 'saved_item_ids' => []], ['saved_item_ids' => $undefined]],
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     * @param  array<string, string>  $errors
     */
    #[DataProvider('invalidInputs')]
    public function test_入力が正しくなければ422で、何も変えない(array $body, array $errors): void
    {
        $before = $this->snapshot();

        $response = $this->add($body)->assertUnprocessable()->assertJsonPath('code', 'validation_error');

        $this->assertSame(array_map(fn (string $message) => [$message], $errors), $response->json('errors'));
        $this->assertSame($before, $this->snapshot());
        $this->assertNull($this->reading->fresh()->registered_at);
        $this->assertSame(0, $this->itemAdditions($this->user));
    }
}
