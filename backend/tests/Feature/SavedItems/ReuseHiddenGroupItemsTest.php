<?php

namespace Tests\Feature\SavedItems;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * D-293：隠したグループの中の項目を戻す（API-34 の unhide_item_ids）と、その取り消し（API-11 の undo_reuse と reopened_group）。
 * グループを再表示し、選んだ項目だけを出して、残りは個別に隠す。
 */
class ReuseHiddenGroupItemsTest extends ListApiTestCase
{
    private User $user;

    private User $family;

    private PackingList $list;

    /** 隠したグループ */
    private PackingListGroup $baby;

    /** チェック済み */
    private PackingListItem $diaper;

    /** 未チェック */
    private PackingListItem $wipes;

    /** チェック済み */
    private PackingListItem $bottle;

    /** グループを隠す前から、個別にも隠していた項目 */
    private PackingListItem $milkPowder;

    /** ほかのグループの、表示している項目 */
    private PackingListItem $rice;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->family = User::factory()->create();
        // 買い物以外のカテゴリーで、くり返し使うリストの設定はオフ（戻す処理は設定もカテゴリーも見ない、D-290）
        $this->list = PackingList::factory()->for($this->user)->create([
            'category_id' => $this->categoryId('旅行・お泊まり'),
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
        $this->list->members()->create(['user_id' => $this->family->id]);
        $food = PackingListGroup::factory()->for($this->list)->create(['name' => '食品', 'sort_order' => 0]);
        $this->baby = PackingListGroup::factory()->for($this->list)->create(['name' => '赤ちゃん用品', 'sort_order' => 1, 'is_hidden' => true]);
        $this->rice = $this->item('米', 5, ['group_id' => $food->id, 'is_checked' => false]);
        $this->diaper = $this->item('おむつ', 10, ['group_id' => $this->baby->id, 'memo' => 'Mサイズ']);
        $this->wipes = $this->item('おしりふき', 20, ['group_id' => $this->baby->id, 'is_checked' => false]);
        $this->bottle = $this->item('哺乳瓶', 30, ['group_id' => $this->baby->id]);
        $this->milkPowder = $this->item('粉ミルク', 40, ['group_id' => $this->baby->id, 'is_hidden' => true]);
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function item(string $name, int $daysAgo, array $attributes): PackingListItem
    {
        $item = PackingListItem::factory()->for($this->list)->create([
            'name' => $name,
            'is_checked' => true,
            'sort_order' => $this->list->items()->count() + 1,
            ...$attributes,
        ]);
        $item->forceFill(['last_checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id])->save();
        PackingListItemCheck::insert([
            'packing_list_item_id' => $item->id, 'checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id,
        ]);

        return $item->fresh();
    }

    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * 画面が隠れていると見ている項目を戻す（$unhide を省略したら、選んだ項目のすべて）。
     *
     * @param  list<PackingListItem>  $items
     * @param  list<PackingListItem>|null  $unhide
     * @param  array<string, mixed>  $extra
     */
    private function reuse(array $items, ?User $user = null, ?array $unhide = null, array $extra = []): TestResponse
    {
        return $this->actingAsUser($user ?? $this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [],
            'item_ids' => array_column($items, 'id'),
            'unhide_item_ids' => array_column($unhide ?? $items, 'id'),
            'base_revision' => 0,
            ...$extra,
        ]);
    }

    /**
     * API-34 の応答のとおりに、1件の追加を取り消す（画面の「元に戻す」「取り消す」）。
     *
     * @param  array<string, mixed>|null  $reopened  API-34 が返した reopened_groups の1つ
     */
    private function undo(PackingListItem $item, bool $wasChecked, ?array $reopened, ?User $user = null): TestResponse
    {
        return $this->actingAsUser($user ?? $this->user)->patchJson("/api/items/{$item->id}", [
            ...($wasChecked ? ['is_checked' => true] : []),
            'is_hidden' => true,
            'undo_reuse' => true,
            ...($reopened === null ? [] : ['reopened_group' => $reopened]),
        ]);
    }

    /**
     * グループと中の項目の、画面に出るかとチェックに関わる値。
     *
     * @return array<string, mixed>
     */
    private function state(): array
    {
        return [
            'group' => $this->baby->fresh()->only(['name', 'sort_order', 'is_hidden', 'is_checked']),
            'items' => $this->list->items()->orderBy('id')->get()
                ->map(fn (PackingListItem $item) => [
                    ...$item->only(['id', 'name', 'memo', 'group_id', 'sort_order', 'is_checked', 'is_hidden']),
                    'last' => $item->last_checked_at?->toJSON(),
                    'previous' => $item->previous_checked_at?->toJSON(),
                    'checks' => PackingListItemCheck::where('packing_list_item_id', $item->id)->count(),
                ])->all(),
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

    public function test_隠したグループの中の1件を戻すと、グループを再表示し、選んだ項目だけを出して残りは個別に隠す(): void
    {
        $before = $this->state();

        $this->reuse([$this->diaper])
            ->assertCreated()
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.unchecked_items.0.id', $this->diaper->id)
            ->assertJsonPath('data.unchecked_items.0.is_checked', false)
            ->assertJsonPath('data.unchecked_items.0.is_hidden', false)
            ->assertJsonPath('data.reused_items', [['id' => $this->diaper->id, 'was_checked' => true, 'was_hidden' => true]])
            // もともと個別に隠していた粉ミルクは入れない（取り消したときも、個別に隠したまま残す）
            ->assertJsonPath('data.reopened_groups', [[
                'id' => $this->baby->id, 'was_checked' => false, 'item_ids' => [$this->diaper->id, $this->wipes->id, $this->bottle->id],
            ]])
            ->assertJsonPath('data.hidden_item_ids', []);

        $this->assertSame(['米', 'おむつ'], $this->shown());
        // 変わるのは、グループと項目の「隠す」と、選んだ項目のチェックだけ。所属・順番・メモ・履歴・選んでいない項目のチェックは残る
        $expected = $before;
        $expected['group']['is_hidden'] = false;
        $expected['items'][1]['is_checked'] = false;
        $expected['items'][2]['is_hidden'] = true;
        $expected['items'][3]['is_hidden'] = true;
        $this->assertSame($expected, $this->state());
        // D-25・D-250：版も一覧の順番（親の更新日時）も変えない
        $list = $this->list->fresh();
        $this->assertSame(3, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isBefore(now()->subHours(12)));
    }

    public function test_続けて別の項目を戻しても、先に戻した項目は隠さず、1件ずつ増える(): void
    {
        $this->reuse([$this->diaper])->assertCreated();

        // 未チェックの項目は、そのまま再表示する。グループはもう表示しているので、再表示したグループは返さない
        $this->reuse([$this->wipes])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [['id' => $this->wipes->id, 'was_checked' => false, 'was_hidden' => true]])
            ->assertJsonPath('data.reopened_groups', []);
        $this->assertSame(['米', 'おむつ', 'おしりふき'], $this->shown());

        // グループと項目の両方を隠していたものも戻せる
        $this->reuse([$this->milkPowder])->assertCreated();
        $this->assertSame(['米', 'おむつ', 'おしりふき', '粉ミルク'], $this->shown());
        $this->assertTrue($this->bottle->fresh()->is_hidden);
        $this->assertTrue($this->bottle->fresh()->is_checked);
    }

    public function test_まとめて選んだ項目だけを出し、グループごとに再表示する(): void
    {
        $sea = PackingListGroup::factory()->for($this->list)->create(['name' => '海', 'sort_order' => 2, 'is_hidden' => true, 'is_checked' => true]);
        $swimsuit = $this->item('水着', 50, ['group_id' => $sea->id]);
        $ring = $this->item('浮き輪', 60, ['group_id' => $sea->id]);

        $this->reuse([$swimsuit, $this->milkPowder, $this->diaper])
            ->assertCreated()
            ->assertJsonCount(3, 'data.reused_items')
            ->assertJsonPath('data.reopened_groups.0.id', $this->baby->id)
            ->assertJsonPath('data.reopened_groups.1', ['id' => $sea->id, 'was_checked' => true, 'item_ids' => [$swimsuit->id, $ring->id]]);

        $this->assertSame(['米', 'おむつ', '粉ミルク', '水着'], $this->shown());
        // D-106：空のグループに付けたチェックは、項目が出るので外す
        $this->assertSame([false, false], [$sea->fresh()->is_hidden, $sea->fresh()->is_checked]);
    }

    public function test_表示しているグループから戻すときは、ほかの項目を隠さない(): void
    {
        $this->baby->forceFill(['is_hidden' => false])->save();

        $this->reuse([$this->milkPowder])->assertCreated()->assertJsonPath('data.reopened_groups', []);

        $this->assertSame(['米', 'おむつ', 'おしりふき', '哺乳瓶', '粉ミルク'], $this->shown());
    }

    public function test_2人が同じグループの別の項目を戻しても、先に出した項目を隠さない(): void
    {
        $this->reuse([$this->diaper], $this->family)->assertCreated();

        // 自分の画面では、まだグループごと隠れて見えている
        $this->reuse([$this->wipes])->assertCreated()->assertJsonPath('data.reopened_groups', []);

        $this->assertSame(['米', 'おむつ', 'おしりふき'], $this->shown());
        $this->assertSame($this->family->id, $this->diaper->fresh()->edited_by);
    }

    public function test_2人が同じ項目を戻しても、重ねて変えない(): void
    {
        $this->reuse([$this->diaper], $this->family)->assertCreated();
        $before = $this->state();

        $this->reuse([$this->diaper])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [])
            ->assertJsonPath('data.reopened_groups', [])
            ->assertJsonPath('data.hidden_item_ids', []);

        $this->assertSame($before, $this->state());
        $this->assertSame(5, $this->list->items()->count());
    }

    public function test_ほかのメンバーがグループごと再表示した後は、チェックだけを外し、ほかの項目を隠さない(): void
    {
        $this->actingAsUser($this->family)->patchJson("/api/groups/{$this->baby->id}", ['is_hidden' => false])->assertOk();

        $this->reuse([$this->diaper])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [['id' => $this->diaper->id, 'was_checked' => true, 'was_hidden' => false]])
            ->assertJsonPath('data.reopened_groups', []);

        $this->assertSame(['米', 'おむつ', 'おしりふき', '哺乳瓶'], $this->shown());
    }

    public function test_画面が見えていると思っていた項目は、ほかのメンバーがグループごと隠した後は戻さない(): void
    {
        $this->baby->forceFill(['is_hidden' => false])->save();
        $this->actingAsUser($this->family)->patchJson("/api/groups/{$this->baby->id}", ['is_hidden' => true])->assertOk();
        $before = $this->state();

        // 一緒に送った、隠していない項目はそのまま戻す（全体を断らない）
        $this->rice->forceFill(['is_checked' => true])->save();
        $this->reuse([$this->diaper, $this->rice], unhide: [])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [['id' => $this->rice->id, 'was_checked' => true, 'was_hidden' => false]])
            ->assertJsonPath('data.reopened_groups', [])
            ->assertJsonPath('data.hidden_item_ids', [$this->diaper->id]);

        $this->assertSame($before, $this->state());
    }

    public function test_見た後に買われていた項目では、グループを再表示しない(): void
    {
        $seen = $this->diaper->last_checked_at->toJSON();
        $this->diaper->forceFill(['last_checked_at' => now()])->save();
        $before = $this->state();

        $this->reuse([$this->diaper], extra: ['item_last_checked_ats' => [$seen]])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [])
            ->assertJsonPath('data.reopened_groups', [])
            ->assertJsonPath('data.hidden_item_ids', []);

        $this->assertSame($before, $this->state());

        // 買われた後に外されて、隠れたまま未チェックなら、隠れていて戻さなかった項目として返す
        $this->diaper->fresh()->forceFill(['is_checked' => false])->save();
        $this->reuse([$this->diaper], extra: ['item_last_checked_ats' => [$seen]])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [])
            ->assertJsonPath('data.hidden_item_ids', [$this->diaper->id]);
        $this->assertTrue($this->baby->fresh()->is_hidden);
    }

    public function test_同じ名前の保存したグループを一緒に足しても、足した項目は隠さない(): void
    {
        $saved = $this->user->savedGroups()->create(['name' => '赤ちゃん用品', 'category_id' => $this->list->category_id]);
        $saved->items()->create(['name' => 'よだれかけ', 'sort_order' => 0]);

        $this->reuse([$this->diaper], extra: ['saved_group_ids' => [$saved->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonPath('data.groups', [])
            ->assertJsonPath('data.items.0.group_id', $this->baby->id)
            ->assertJsonPath('data.reopened_groups.0.id', $this->baby->id);

        $this->assertEqualsCanonicalizing(['米', 'おむつ', 'よだれかけ'], $this->shown());
    }

    public function test_戻せない項目が混ざっていたら、グループも項目も何も変えない(): void
    {
        $other = PackingListItem::factory()->for(PackingList::factory()->for($this->user))->create();
        $before = $this->state();

        $this->reuse([$this->diaper, $other])->assertUnprocessable()->assertJsonPath('errors.item_ids.0', '追加する項目を選び直してください。');
        $this->diaper->delete();
        $this->reuse([$this->wipes, $this->diaper])->assertUnprocessable();
        $this->diaper->restore();

        $this->assertSame($before, $this->state());
    }

    public function test_削除したばかりの項目は、元に戻しても選んでいない項目として隠れている(): void
    {
        $this->actingAsUser($this->user)->deleteJson("/api/items/{$this->wipes->id}")->assertOk();
        $this->reuse([$this->diaper])->assertCreated()->assertJsonPath('data.reopened_groups.0.item_ids', [$this->diaper->id, $this->bottle->id]);
        $this->actingAsUser($this->user)->postJson("/api/items/{$this->wipes->id}/restore")->assertOk();

        $this->assertSame(['米', 'おむつ'], $this->shown());
    }

    public function test_メンバーも戻せてほかの人へ配信し、ほかの人のリストは404(): void
    {
        $this->reuse([$this->diaper], User::factory()->create())->assertNotFound();
        $this->assertTrue($this->baby->fresh()->is_hidden);

        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($this->list->id, null));
        $this->reuse([$this->diaper], $this->family)->assertCreated();
        $this->assertSame(['米', 'おむつ'], $this->shown());
    }

    public function test_取り消すと、グループと項目の隠れ方もチェックも履歴も、追加する前と同じに戻る(): void
    {
        $this->baby->forceFill(['is_checked' => true])->save();
        foreach ([[$this->diaper, true], [$this->wipes, false], [$this->milkPowder, true]] as [$item, $wasChecked]) {
            $before = $this->state();
            $reopened = $this->reuse([$item])->assertCreated()->json('data.reopened_groups.0');

            $this->undo($item, $wasChecked, $reopened)
                ->assertOk()
                ->assertJsonPath('data.is_checked', $wasChecked)
                ->assertJsonPath('data.is_group_hidden', true);

            $this->assertSame($before, $this->state(), $item->name);
        }
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_一緒に戻した項目は、最後の1件を取り消したときにグループごと隠れる(): void
    {
        $before = $this->state();
        $reopened = $this->reuse([$this->diaper, $this->milkPowder, $this->wipes])->assertCreated()->json('data.reopened_groups.0');

        $this->undo($this->milkPowder, true, $reopened)->assertOk()->assertJsonPath('data.is_group_hidden', false)->assertJsonPath('data.is_hidden', true);
        $this->undo($this->diaper, true, $reopened)->assertOk()->assertJsonPath('data.is_group_hidden', false);
        $this->assertSame(['米', 'おしりふき'], $this->shown());
        $this->undo($this->wipes, false, $reopened)->assertOk()->assertJsonPath('data.is_group_hidden', true);

        $this->assertSame($before, $this->state());
    }

    public function test_2回に分けて戻した項目も、どちらを先に取り消してもグループごと隠した状態へ戻せる(): void
    {
        $before = $this->state();
        $reopened = $this->reuse([$this->diaper])->assertCreated()->json('data.reopened_groups.0');
        $this->reuse([$this->wipes])->assertCreated();

        $this->undo($this->diaper, true, $reopened)->assertOk()->assertJsonPath('data.is_group_hidden', false);
        $this->undo($this->wipes, false, $reopened)->assertOk()->assertJsonPath('data.is_group_hidden', true);

        $this->assertSame($before, $this->state());
    }

    /**
     * @param  \Closure(self): void  $arrange  追加した後の、ほかのメンバーの操作
     * @param  list<string>  $shown
     */
    #[DataProvider('changesByOthers')]
    public function test_ほかのメンバーが出した項目があれば、取り消してもグループは隠さず、選んだ項目だけを隠す(\Closure $arrange, array $shown): void
    {
        $reopened = $this->reuse([$this->diaper])->assertCreated()->json('data.reopened_groups.0');
        $arrange($this);

        $this->undo($this->diaper, true, $reopened)
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.is_hidden', true)
            ->assertJsonPath('data.is_group_hidden', false);

        $this->assertFalse($this->baby->fresh()->is_hidden);
        $this->assertSame($shown, $this->shown());
    }

    /**
     * @return array<string, array{\Closure(self): void, list<string>}>
     */
    public static function changesByOthers(): array
    {
        return [
            '別の項目を戻した' => [fn (self $t) => $t->reuse([$t->wipes], $t->family)->assertCreated(), ['米', 'おしりふき']],
            '別の項目を戻してチェックした' => [function (self $t) {
                $t->reuse([$t->wipes], $t->family)->assertCreated();
                $t->actingAsUser($t->family)->patchJson("/api/items/{$t->wipes->id}", ['is_checked' => true])->assertOk();
            }, ['米', 'おしりふき']],
            '別の項目を再表示した' => [
                fn (self $t) => $t->actingAsUser($t->family)->patchJson("/api/items/{$t->bottle->id}", ['is_hidden' => false])->assertOk(),
                ['米', '哺乳瓶'],
            ],
            '項目を足した' => [
                fn (self $t) => PackingListItem::factory()->for($t->list)->create(['name' => 'よだれかけ', 'group_id' => $t->baby->id, 'sort_order' => 99]),
                ['米', 'よだれかけ'],
            ],
        ];
    }

    /**
     * @param  \Closure(self): void  $arrange
     */
    #[DataProvider('undoRefusals')]
    public function test_戻した後にほかのメンバーが変えていたら、取り消しは何も変えない(\Closure $arrange): void
    {
        $reopened = $this->reuse([$this->diaper])->assertCreated()->json('data.reopened_groups.0');
        $arrange($this);
        $before = $this->state();

        $this->undo($this->diaper, true, $reopened)->assertOk();

        $this->assertSame($before, $this->state());
    }

    /**
     * @return array<string, array{\Closure(self): void}>
     */
    public static function undoRefusals(): array
    {
        return [
            'グループごと隠した' => [fn (self $t) => $t->actingAsUser($t->family)->patchJson("/api/groups/{$t->baby->id}", ['is_hidden' => true])->assertOk()],
            '買った' => [fn (self $t) => $t->actingAsUser($t->family)->patchJson("/api/items/{$t->diaper->id}", ['is_checked' => true])->assertOk()],
            '名前を変えた' => [fn (self $t) => $t->actingAsUser($t->family)->patchJson("/api/items/{$t->diaper->id}", ['name' => 'おむつ（L）'])->assertOk()],
        ];
    }

    public function test_戻した後にほかのグループへ移した項目は、その場所で隠し、元のグループは変えない(): void
    {
        $reopened = $this->reuse([$this->diaper])->assertCreated()->json('data.reopened_groups.0');
        $this->diaper->fresh()->forceFill(['group_id' => $this->rice->group_id])->save();

        $this->undo($this->diaper, true, $reopened)->assertOk()->assertJsonPath('data.is_hidden', true)->assertJsonPath('data.is_group_hidden', false);

        $this->assertFalse($this->baby->fresh()->is_hidden);
        $this->assertTrue($this->wipes->fresh()->is_hidden);
        $this->assertSame($this->rice->group_id, $this->diaper->fresh()->group_id);
    }

    public function test_取り消しで再表示したグループを送らなければ、項目だけを個別に隠し、グループの状態は返さない(): void
    {
        $this->reuse([$this->diaper])->assertCreated();

        $this->undo($this->diaper, true, null)->assertOk()->assertJsonPath('data.is_hidden', true)->assertJsonMissingPath('data.is_group_hidden');

        $this->assertFalse($this->baby->fresh()->is_hidden);
    }

    /**
     * @param  \Closure(self, array<string, mixed>): array<string, mixed>  $body
     */
    #[DataProvider('invalidReopenedGroups')]
    public function test_取り消しに添えるグループの入力が正しくなければ422で、何も変えない(\Closure $body): void
    {
        $reopened = $this->reuse([$this->diaper])->assertCreated()->json('data.reopened_groups.0');
        $before = $this->state();

        $errors = $this->actingAsUser($this->user)->patchJson("/api/items/{$this->diaper->id}", [
            'is_checked' => true, 'is_hidden' => true, 'undo_reuse' => true, ...$body($this, $reopened),
        ])->assertUnprocessable()->assertJsonPath('code', 'validation_error')->json('errors');

        $this->assertSame(['チェック状態が正しくありません。もう一度操作してください。'], array_values(array_unique(array_merge(...array_values($errors)))));
        $this->assertSame($before, $this->state());
    }

    /**
     * @return array<string, array{\Closure(self, array<string, mixed>): array<string, mixed>}>
     */
    public static function invalidReopenedGroups(): array
    {
        return [
            '配列でない' => [fn (self $t, array $g) => ['reopened_group' => $g['id']]],
            '空' => [fn (self $t, array $g) => ['reopened_group' => []]],
            '知らないキー' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'name' => 'x']]],
            'IDが文字列' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'id' => (string) $g['id']]]],
            'チェックが数字' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'was_checked' => 0]]],
            '項目がnull' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'item_ids' => null]]],
            '項目が文字列' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'item_ids' => ['1']]]],
            '項目の重複' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'item_ids' => [1, 1]]]],
            '項目が2001個' => [fn (self $t, array $g) => ['reopened_group' => [...$g, 'item_ids' => range(1, 2001)]]],
            '取り消しの印がfalse' => [fn (self $t, array $g) => ['undo_reuse' => false, 'reopened_group' => $g]],
        ];
    }
}
