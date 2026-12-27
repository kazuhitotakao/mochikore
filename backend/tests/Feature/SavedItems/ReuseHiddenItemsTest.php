<?php

namespace Tests\Feature\SavedItems;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\SavedItem;
use App\Models\User;
use App\Services\ListChangeNotifier;
use Illuminate\Support\Arr;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * D-285：項目だけを非表示にしたものを、「いつもの」などから今日のリストへ戻す（API-34 の unhide_item_ids）と、
 * その「元に戻す」（API-11 の undo_reuse と is_hidden）。
 */
class ReuseHiddenItemsTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    private PackingListGroup $daily;

    /** 表示・チェック済み */
    private PackingListItem $milk;

    /** 非表示・チェック済み */
    private PackingListItem $wrap;

    /** 非表示・未チェック（買ったことはある） */
    private PackingListItem $flour;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'category_id' => $this->categoryId('買い物'),
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
        $this->daily = PackingListGroup::factory()->for($this->list)->create(['name' => '日用品', 'sort_order' => 0]);
        $this->milk = $this->item('牛乳', 6);
        $this->wrap = $this->item('ラップ', 20, ['is_hidden' => true, 'group_id' => $this->daily->id, 'memo' => '30cm']);
        $this->flour = $this->item('小麦粉', 40, ['is_hidden' => true, 'is_checked' => false]);
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function item(string $name, ?int $daysAgo, array $attributes = []): PackingListItem
    {
        $item = PackingListItem::factory()->for($this->list)->create([
            'name' => $name,
            'is_checked' => true,
            'sort_order' => $this->list->items()->count() + 1,
            ...$attributes,
        ]);
        if ($daysAgo !== null) {
            $item->forceFill(['last_checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id])->save();
            PackingListItemCheck::insert([
                'packing_list_item_id' => $item->id, 'checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id,
            ]);
        }

        return $item->fresh();
    }

    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @param  list<int>  $itemIds
     * @param  list<int>|null  $unhide
     * @param  array<string, mixed>  $extra
     */
    private function reuse(array $itemIds, ?array $unhide = null, ?User $user = null, array $extra = []): TestResponse
    {
        return $this->actingAsUser($user ?? $this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [],
            'item_ids' => $itemIds,
            ...($unhide === null ? [] : ['unhide_item_ids' => $unhide]),
            'base_revision' => 3,
            ...$extra,
        ]);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function patchItem(PackingListItem $item, array $body, ?User $user = null): TestResponse
    {
        return $this->actingAsUser($user ?? $this->user)->patchJson("/api/items/{$item->id}", $body);
    }

    private function checks(PackingListItem $item): int
    {
        return PackingListItemCheck::where('packing_list_item_id', $item->id)->count();
    }

    public function test_非表示でチェック済みの項目は、非表示を解除してチェックを外し、ほかは何も変えない(): void
    {
        $before = $this->wrap->fresh();

        $this->reuse([$this->wrap->id], [$this->wrap->id])
            ->assertCreated()
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.unchecked_items.0.id', $this->wrap->id)
            ->assertJsonPath('data.unchecked_items.0.is_hidden', false)
            ->assertJsonPath('data.unchecked_items.0.is_checked', false)
            ->assertJsonPath('data.unchecked_items.0.last_checked_at', $before->last_checked_at->toJSON())
            // 戻す前の状態。画面の「元に戻す」は、この状態へ戻す
            ->assertJsonPath('data.reused_items', [['id' => $this->wrap->id, 'was_checked' => true, 'was_hidden' => true]]);

        $wrap = $this->wrap->fresh();
        $this->assertFalse($wrap->is_hidden);
        $this->assertFalse($wrap->is_checked);
        // 新しい項目を作らず、名前・メモ・グループ・順番・前回のチェック・履歴を残す。追加しただけでは購入の記録を作らない
        $this->assertSame(3, $this->list->items()->count());
        $this->assertSame(['ラップ', '30cm', $this->daily->id, $before->sort_order], [$wrap->name, $wrap->memo, $wrap->group_id, $wrap->sort_order]);
        $this->assertTrue($wrap->last_checked_at->equalTo($before->last_checked_at));
        $this->assertNull($wrap->previous_checked_at);
        $this->assertSame(1, $this->checks($this->wrap));
        // D-272：外した日時は覚えず、戻した人を最後に追加した人にする
        $this->assertNull($wrap->unchecked_at);
        $this->assertSame($this->user->id, $wrap->edited_by);
        // 選ばなかった項目は変えない
        $this->assertTrue($this->flour->fresh()->is_hidden);
        $this->assertTrue($this->milk->fresh()->is_checked);
        // D-25・D-250：版も一覧の順番（親の更新日時）も変えない
        $list = $this->list->fresh();
        $this->assertSame(3, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isBefore(now()->subHours(12)));
    }

    public function test_非表示で未チェックの項目は、非表示の解除だけを行う(): void
    {
        $before = $this->flour->fresh();

        $this->reuse([$this->flour->id], [$this->flour->id])
            ->assertCreated()
            ->assertJsonPath('data.unchecked_items.0.is_hidden', false)
            ->assertJsonPath('data.unchecked_items.0.is_checked', false)
            ->assertJsonPath('data.reused_items', [['id' => $this->flour->id, 'was_checked' => false, 'was_hidden' => true]]);

        $flour = $this->flour->fresh();
        $this->assertFalse($flour->is_hidden);
        $this->assertFalse($flour->is_checked);
        $this->assertTrue($flour->last_checked_at->equalTo($before->last_checked_at));
        $this->assertSame(1, $this->checks($this->flour));
    }

    public function test_表示の項目と非表示の項目を一緒に戻せ、項目ごとに戻す前の状態を返す(): void
    {
        $this->reuse([$this->milk->id, $this->wrap->id, $this->flour->id], [$this->wrap->id, $this->flour->id])
            ->assertCreated()
            ->assertJsonPath('data.reused_items', [
                ['id' => $this->milk->id, 'was_checked' => true, 'was_hidden' => false],
                ['id' => $this->wrap->id, 'was_checked' => true, 'was_hidden' => true],
                ['id' => $this->flour->id, 'was_checked' => false, 'was_hidden' => true],
            ]);

        foreach ([$this->milk, $this->wrap, $this->flour] as $item) {
            $this->assertSame([false, false], [$item->fresh()->is_checked, $item->fresh()->is_hidden]);
        }
    }

    public function test_非表示の解除を頼まれていない非表示の項目は、何も変えない(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        // 自分の画面は牛乳を表示・チェック済みと見ている。その後、家族が牛乳を非表示にした（まだ画面に届いていない）
        $this->patchItem($this->milk, ['is_hidden' => true], $family)->assertOk();
        $before = $this->milk->fresh();

        // 旧画面（unhide_item_ids を送らない）も同じ
        foreach ([[], null] as $unhide) {
            $this->reuse([$this->milk->id], $unhide)
                ->assertCreated()
                ->assertJsonPath('data.unchecked_items.0.is_hidden', true)
                ->assertJsonPath('data.unchecked_items.0.is_checked', true)
                ->assertJsonPath('data.reused_items', []);
        }

        // 家族が非表示にしたのを解除せず、見えないままチェックだけ外すこともしない
        $this->assertEquals($before->getAttributes(), $this->milk->fresh()->getAttributes());
    }

    public function test_画面は非表示と見ていても、すでに表示へ戻されていた項目は、チェックだけを外す(): void
    {
        $this->patchItem($this->wrap, ['is_hidden' => false])->assertOk();

        $this->reuse([$this->wrap->id], [$this->wrap->id])
            ->assertCreated()
            // 「元に戻す」で、ほかの人が表示へ戻したのを非表示にしないよう、Laravel が見た状態を返す
            ->assertJsonPath('data.reused_items', [['id' => $this->wrap->id, 'was_checked' => true, 'was_hidden' => false]]);

        $this->assertSame([false, false], [$this->wrap->fresh()->is_checked, $this->wrap->fresh()->is_hidden]);
    }

    public function test_すでに今日のリストにある項目は何も変えず、2回送っても重ねて戻さない(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        // 家族が先に戻した
        $this->reuse([$this->flour->id, $this->wrap->id], [$this->flour->id, $this->wrap->id], $family)->assertCreated();
        $before = [$this->flour->fresh()->getAttributes(), $this->wrap->fresh()->getAttributes()];

        // 自分の古い画面から同じ項目を送る
        $this->reuse([$this->flour->id, $this->wrap->id], [$this->flour->id, $this->wrap->id])
            ->assertCreated()
            ->assertJsonPath('data.unchecked_items.*.is_hidden', [false, false])
            ->assertJsonPath('data.reused_items', []);

        // 戻した人（「元に戻す」ができる人）は家族のまま。新しい項目も作らない
        $this->assertEquals($before, [$this->flour->fresh()->getAttributes(), $this->wrap->fresh()->getAttributes()]);
        $this->assertSame($family->id, $this->wrap->fresh()->edited_by);
        $this->assertSame(3, $this->list->items()->count());
    }

    public function test_見た後に買われていた非表示の項目は、戻さない(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        $seen = $this->wrap->fresh()->last_checked_at->toJSON();
        // 家族が戻して、買って、また非表示にした（自分の画面にはまだ届いていない）
        $this->reuse([$this->wrap->id], [$this->wrap->id], $family)->assertCreated();
        $this->patchItem($this->wrap, ['is_checked' => true], $family)->assertOk();
        $this->patchItem($this->wrap, ['is_hidden' => true], $family)->assertOk();
        $before = $this->wrap->fresh();

        $this->reuse([$this->wrap->id, $this->milk->id], [$this->wrap->id], null, [
            'item_last_checked_ats' => [$seen, null],
        ])->assertCreated()
            // ほかの項目はそのまま戻す（全体を断らない、D-280）
            ->assertJsonPath('data.reused_items', [['id' => $this->milk->id, 'was_checked' => true, 'was_hidden' => false]]);

        $this->assertEquals($before->getAttributes(), $this->wrap->fresh()->getAttributes());
        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    public function test_非表示のグループの中の項目は戻せず、グループも所属も変えない(): void
    {
        $season = PackingListGroup::factory()->for($this->list)->create(['name' => '季節のもの', 'sort_order' => 1, 'is_hidden' => true]);
        $kairo = $this->item('カイロ', 30, ['group_id' => $season->id]);
        $sunscreen = $this->item('日焼け止め', 60, ['group_id' => $season->id, 'is_hidden' => true]);

        foreach ([[[$kairo->id], null], [[$kairo->id], []], [[$sunscreen->id], [$sunscreen->id]], [[$this->milk->id, $kairo->id], []]] as [$ids, $unhide]) {
            $this->reuse($ids, $unhide)
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error')
                ->assertJsonPath('errors.item_ids.0', '追加する項目を選び直してください。');
        }

        $this->assertTrue($season->fresh()->is_hidden);
        $this->assertSame([true, false, $season->id], [$kairo->fresh()->is_checked, $kairo->fresh()->is_hidden, $kairo->fresh()->group_id]);
        $this->assertSame([true, true, $season->id], [$sunscreen->fresh()->is_checked, $sunscreen->fresh()->is_hidden, $sunscreen->fresh()->group_id]);
        // 一緒に送ったほかの項目も戻さない（部分的に変えない）
        $this->assertTrue($this->milk->fresh()->is_checked);
    }

    public function test_非表示を解除した項目のグループは、空のときのチェックの記録を外す(): void
    {
        // D-106：見えている項目がないグループに付けたチェック
        $this->daily->forceFill(['is_checked' => true])->save();
        $other = PackingListGroup::factory()->for($this->list)->create(['name' => '食品', 'sort_order' => 1, 'is_checked' => true]);

        $this->reuse([$this->wrap->id], [$this->wrap->id])->assertCreated();

        $this->assertFalse($this->daily->fresh()->is_checked);
        $this->assertTrue($other->fresh()->is_checked);
    }

    public function test_戻した後のチェックは新しい購入として記録し、自動で非表示へは戻さない(): void
    {
        $before = $this->wrap->fresh();
        $this->reuse([$this->wrap->id], [$this->wrap->id])->assertCreated();

        $this->travel(20)->seconds();
        $this->patchItem($this->wrap, ['is_checked' => true])->assertOk()->assertJsonPath('data.is_hidden', false);

        $wrap = $this->wrap->fresh();
        $this->assertSame([true, false], [$wrap->is_checked, $wrap->is_hidden]);
        // D-272：1分以内でも、付け直しにしない
        $this->assertTrue($wrap->last_checked_at->isAfter(now()->subMinute()));
        $this->assertTrue($wrap->previous_checked_at->equalTo($before->last_checked_at));
        $this->assertSame(2, $this->checks($this->wrap));
    }

    public function test_共同編集のメンバーも非表示の項目を戻せ、ほかのメンバーへ配信する(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        $this->mock(ListChangeNotifier::class, fn ($mock) => $mock->shouldReceive('notify')->once()->with($this->list->id, null));

        $this->reuse([$this->wrap->id], [$this->wrap->id], $family)->assertCreated();

        $wrap = $this->wrap->fresh();
        $this->assertSame([false, false, $family->id], [$wrap->is_checked, $wrap->is_hidden, $wrap->edited_by]);
    }

    public function test_ほかの人のリストの非表示の項目は戻せない(): void
    {
        $this->reuse([$this->wrap->id], [$this->wrap->id], User::factory()->create())->assertNotFound();

        $this->assertSame([true, true], [$this->wrap->fresh()->is_checked, $this->wrap->fresh()->is_hidden]);
    }

    public function test_非表示の項目にも、普段の購入間隔を返し、戻しても変わらない(): void
    {
        // 7日ごとに4回買って、非表示にした項目
        $bags = $this->item('ゴミ袋', 6, ['is_hidden' => true]);
        foreach ([13, 20, 27] as $daysAgo) {
            PackingListItemCheck::insert([
                'packing_list_item_id' => $bags->id, 'checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id,
            ]);
        }
        $interval = fn () => collect($this->actingAsUser($this->user)->getJson("/api/lists/{$this->list->id}")->assertOk()->json('data.items'))
            ->firstWhere('id', $bags->id)['purchase_interval_days'];

        $this->assertEquals(7, $interval());

        $this->reuse([$bags->id], [$bags->id])->assertCreated();

        $this->assertEquals(7, $interval());
        $this->assertSame(4, $this->checks($bags));
    }

    public function test_「元に戻す」は、非表示でチェック済みだった項目を、記録を変えずに元の状態へ戻す(): void
    {
        $before = $this->wrap->fresh();
        $this->reuse([$this->wrap->id], [$this->wrap->id])->assertCreated();

        $this->travel(3)->minutes();
        $this->patchItem($this->wrap, ['is_checked' => true, 'is_hidden' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.is_hidden', true)
            ->assertJsonPath('data.last_checked_at', $before->last_checked_at->toJSON());

        $wrap = $this->wrap->fresh();
        $this->assertSame([true, true], [$wrap->is_checked, $wrap->is_hidden]);
        $this->assertTrue($wrap->last_checked_at->equalTo($before->last_checked_at));
        $this->assertNull($wrap->previous_checked_at);
        $this->assertSame(1, $this->checks($this->wrap));
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_「元に戻す」は、非表示で未チェックだった項目を、非表示で未チェックへ戻す(): void
    {
        // 一度もチェックしていない項目でも、非表示の解除だけなら取り消せる
        $starch = $this->item('片栗粉', null, ['is_hidden' => true, 'is_checked' => false]);

        foreach ([$this->flour, $starch] as $item) {
            $before = $item->fresh();
            $this->reuse([$item->id], [$item->id])->assertCreated();
            $this->assertFalse($item->fresh()->is_hidden);

            $this->patchItem($item, ['is_hidden' => true, 'undo_reuse' => true])
                ->assertOk()
                ->assertJsonPath('data.is_checked', false)
                ->assertJsonPath('data.is_hidden', true);

            $after = $item->fresh();
            $this->assertSame([false, true], [$after->is_checked, $after->is_hidden]);
            $this->assertEquals($before->last_checked_at, $after->last_checked_at);
            $this->assertSame($this->checks($item), $before->last_checked_at === null ? 0 : 1);
        }
    }

    /**
     * @param  \Closure(self, PackingListItem, User): void  $arrange
     * @param  array{bool, bool}  $expected  [is_checked, is_hidden]
     */
    #[DataProvider('undoRefusals')]
    public function test_「元に戻す」は、戻した直後のままでなければチェックも非表示も変えない(\Closure $arrange, array $expected): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        $this->reuse([$this->wrap->id], [$this->wrap->id])->assertCreated();
        $arrange($this, $this->wrap, $family);
        $before = $this->wrap->fresh();
        $checks = $this->checks($this->wrap);

        $this->patchItem($this->wrap, ['is_checked' => true, 'is_hidden' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', $expected[0])
            ->assertJsonPath('data.is_hidden', $expected[1]);

        $this->assertEquals($before->getAttributes(), $this->wrap->fresh()->getAttributes());
        $this->assertSame($checks, $this->checks($this->wrap));
    }

    /**
     * @return array<string, array{\Closure(self, PackingListItem, User): void, array{bool, bool}}>
     */
    public static function undoRefusals(): array
    {
        return [
            'ほかのメンバーが買った（その人の購入を残し、非表示にしない）' => [
                fn (self $test, PackingListItem $wrap, User $family) => $test->patchItem($wrap, ['is_checked' => true], $family)->assertOk(),
                [true, false],
            ],
            'ほかのメンバーが非表示にした' => [
                fn (self $test, PackingListItem $wrap, User $family) => $test->patchItem($wrap, ['is_hidden' => true], $family)->assertOk(),
                [false, true],
            ],
            'ほかのメンバーが名前を変えた' => [
                fn (self $test, PackingListItem $wrap, User $family) => $test->patchItem($wrap, ['name' => 'ラップ（大）'], $family)->assertOk(),
                [false, false],
            ],
            '本人が買って、1分たってから外した' => [
                function (self $test, PackingListItem $wrap) {
                    $test->patchItem($wrap, ['is_checked' => true])->assertOk();
                    $test->travel(2)->minutes();
                    $test->patchItem($wrap, ['is_checked' => false])->assertOk();
                },
                [false, false],
            ],
            'ほかのメンバーが戻した項目' => [
                fn (self $test, PackingListItem $wrap, User $family) => $wrap->forceFill(['edited_by' => $family->id])->save(),
                [false, false],
            ],
        ];
    }

    public function test_非表示の解除だけの「元に戻す」も、ほかのメンバーが買った後は何も変えない(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        $this->reuse([$this->flour->id], [$this->flour->id])->assertCreated();
        $this->patchItem($this->flour, ['is_checked' => true], $family)->assertOk();

        $this->patchItem($this->flour, ['is_hidden' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.is_hidden', false);

        $this->assertSame([true, false], [$this->flour->fresh()->is_checked, $this->flour->fresh()->is_hidden]);
    }

    public function test_戻していない項目に「元に戻す」を送っても、非表示にしない(): void
    {
        // 表示・未チェックで、ほかの人が足した項目
        $bread = $this->item('食パン', 3, ['is_checked' => false]);
        $bread->forceFill(['edited_by' => User::factory()->create()->id])->save();

        $this->patchItem($bread, ['is_hidden' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_hidden', false);

        $this->assertFalse($bread->fresh()->is_hidden);
    }

    /**
     * V-09・D-285：undo_reuse は is_checked か is_hidden と一緒に送る。true は、戻す前の状態へ戻すときだけ。
     *
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidUndoBodies')]
    public function test_「元に戻す」の印と非表示の組み合わせが正しくなければ422で、何も変えない(array $body, string $path, string $message): void
    {
        $this->reuse([$this->wrap->id], [$this->wrap->id])->assertCreated();

        $this->patchItem($this->wrap, $body)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath("errors.{$path}.0", $message);

        $this->assertSame([false, false], [$this->wrap->fresh()->is_checked, $this->wrap->fresh()->is_hidden]);
    }

    /**
     * @return array<string, array{array<string, mixed>, string, string}>
     */
    public static function invalidUndoBodies(): array
    {
        $check = 'チェック状態が正しくありません。もう一度操作してください。';

        return [
            '表示にするときにtrue' => [['is_hidden' => false, 'undo_reuse' => true], 'undo_reuse', $check],
            'チェックは付けるが表示にする' => [['is_checked' => true, 'is_hidden' => false, 'undo_reuse' => true], 'undo_reuse', $check],
            '非表示へ戻すがチェックは外す' => [['is_checked' => false, 'is_hidden' => true, 'undo_reuse' => true], 'undo_reuse', $check],
            'どちらもなし' => [['name' => 'ラップ', 'undo_reuse' => true], 'undo_reuse', $check],
            '非表示が文字列' => [['is_hidden' => 'true', 'undo_reuse' => true], 'is_hidden', '非表示の設定が正しくありません。もう一度操作してください。'],
        ];
    }

    public function test_undo_reuseがfalseなら、ふつうの非表示として扱う(): void
    {
        // 戻していない、ほかの人が足した項目でも隠せる（取り消しの条件は見ない）
        $this->milk->forceFill(['edited_by' => User::factory()->create()->id])->save();

        $this->patchItem($this->milk, ['is_hidden' => true, 'undo_reuse' => false])->assertOk()->assertJsonPath('data.is_hidden', true);

        $this->assertSame([true, true], [$this->milk->fresh()->is_checked, $this->milk->fresh()->is_hidden]);
    }

    /**
     * @param  \Closure(self): array<string, mixed>  $body
     */
    #[DataProvider('invalidBodies')]
    public function test_非表示を解除する項目の入力が正しくなければ422で、何も変えない(\Closure $body): void
    {
        $response = $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", [
            'saved_item_ids' => [], 'base_revision' => 3, ...$body($this),
        ])->assertUnprocessable()->assertJsonPath('code', 'validation_error');

        $this->assertContains('追加する項目を選び直してください。', Arr::flatten($response->json('errors')));
        $this->assertSame([true, true], [$this->wrap->fresh()->is_checked, $this->wrap->fresh()->is_hidden]);
        $this->assertTrue($this->milk->fresh()->is_checked);
    }

    /**
     * @return array<string, array{\Closure(self): array<string, mixed>}>
     */
    public static function invalidBodies(): array
    {
        return [
            '配列でない' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => $t->wrap->id]],
            'キー付き' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => ['a' => $t->wrap->id]]],
            '数字の文字列' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => [(string) $t->wrap->id]]],
            '0' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => [0]]],
            '重複' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => [$t->wrap->id, $t->wrap->id]]],
            '戻す項目に入っていない' => [fn (self $t) => ['item_ids' => [$t->milk->id], 'unhide_item_ids' => [$t->wrap->id]]],
            '戻す項目なしで送る' => [fn (self $t) => ['saved_item_ids' => [SavedItem::factory()->for($t->user)->create()->id], 'unhide_item_ids' => [$t->wrap->id]]],
            '2001個' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => range(1, 2001)]],
            '入れ子の配列' => [fn (self $t) => ['item_ids' => [$t->wrap->id], 'unhide_item_ids' => [[$t->wrap->id]]]],
            '戻す項目が入れ子の配列' => [fn (self $t) => ['item_ids' => [[$t->wrap->id]], 'unhide_item_ids' => [$t->wrap->id]]],
            '戻す項目が配列でない' => [fn (self $t) => ['item_ids' => $t->wrap->id, 'unhide_item_ids' => [$t->wrap->id]]],
        ];
    }

    public function test_非表示を解除する項目がnull・空なら、送らないのと同じ(): void
    {
        foreach ([null, []] as $unhide) {
            $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", [
                'saved_item_ids' => [], 'item_ids' => [$this->wrap->id], 'unhide_item_ids' => $unhide, 'base_revision' => 3,
            ])->assertCreated()->assertJsonPath('data.reused_items', []);
        }

        $this->assertSame([true, true], [$this->wrap->fresh()->is_checked, $this->wrap->fresh()->is_hidden]);
    }
}
