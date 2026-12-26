<?php

namespace Tests\Feature\SavedItems;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\SavedItem;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * API-34 の item_ids：「いつもの」で選んだ、このリストの持ち物のチェックを外して戻す（F-49、D-270）。
 */
class UsualShoppingTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    private PackingListGroup $dairy;

    private PackingListItem $milk;

    private PackingListItem $egg;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'category_id' => $this->categoryId('買い物'),
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
        $this->dairy = PackingListGroup::factory()->for($this->list)->create(['name' => '乳製品', 'sort_order' => 0]);
        $this->milk = $this->checkedItem('牛乳', 6, $this->dairy, '低脂肪');
        $this->egg = $this->checkedItem('卵', 1);
    }

    private function checkedItem(string $name, int $daysAgo, ?PackingListGroup $group = null, ?string $memo = null, ?PackingList $list = null): PackingListItem
    {
        $item = PackingListItem::factory()->for($list ?? $this->list)->create([
            'name' => $name,
            'memo' => $memo,
            'group_id' => $group?->id,
            'is_checked' => true,
            'sort_order' => ($list ?? $this->list)->items()->count() + 1,
        ]);
        $item->forceFill(['last_checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id])->save();
        PackingListItemCheck::insert([
            'packing_list_item_id' => $item->id, 'checked_at' => now()->subDays($daysAgo), 'checked_by' => $this->user->id,
        ]);

        return $item;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    /**
     * 1つのテストの中で所有者・メンバーを入れ替えて送るので、前の人のログインを残さない。
     */
    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    private function bulk(array $body, ?User $user = null, ?PackingList $list = null): TestResponse
    {
        $list ??= $this->list;

        return $this->actingAsUser($user ?? $this->user)->postJson("/api/lists/{$list->id}/items/bulk", $body);
    }

    public function test_選んだ持ち物のチェックを外して返し、名前・メモ・グループ・順番・前回・履歴は残す(): void
    {
        $before = $this->milk->fresh();

        $response = $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3]);

        $response->assertCreated()->assertExactJson([
            'data' => [
                'grouping_revision' => 3,
                'groups' => [],
                'items' => [],
                'unchecked_items' => [[
                    'id' => $this->milk->id, 'name' => '牛乳', 'memo' => '低脂肪', 'group_id' => $this->dairy->id,
                    'sort_order' => $before->sort_order, 'is_checked' => false, 'is_hidden' => false,
                    'last_checked_at' => $before->last_checked_at->toJSON(),
                    'previous_checked_at' => null,
                    // D-130・D-223：個人用のリストでは、チェックした人・足した人を返さない
                    'checked_by' => null, 'edited_by' => null,
                ]],
            ],
        ]);

        $milk = $this->milk->fresh();
        $this->assertFalse($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->equalTo($before->last_checked_at));
        $this->assertSame($this->user->id, $milk->checked_by);
        // 新しい持ち物は作らず、履歴も変えない
        $this->assertSame(2, $this->list->items()->count());
        $this->assertSame(1, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
        // 選ばなかった持ち物はチェック済みのまま
        $this->assertTrue($this->egg->fresh()->is_checked);
        // D-25：チェックだけなので、revision も一覧の順番（親の更新日時）も変えない
        $list = $this->list->fresh();
        $this->assertSame(3, $list->grouping_revision);
        $this->assertTrue($list->updated_at->isBefore(now()->subHours(12)));
    }

    public function test_戻した後のチェックは、1分以内でも今の日時で購入として記録する(): void
    {
        $before = $this->milk->fresh();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();
        // D-272：外した日時は覚えない（1分以内の付け直し D-245 にしない）
        $this->assertNull($this->milk->fresh()->unchecked_at);

        $this->travel(20)->seconds();
        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true])->assertOk();

        $milk = $this->milk->fresh();
        $this->assertTrue($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->isAfter(now()->subMinute()));
        $this->assertTrue($milk->previous_checked_at->equalTo($before->last_checked_at));
        $this->assertSame(2, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
    }

    public function test_「元に戻す」は、記録を変えずにチェック済みへ戻す(): void
    {
        $before = $this->milk->fresh();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();

        // D-272：画面の「元に戻す」は、API-11 に undo_reuse を付けて送る。時間は見ない
        $this->travel(3)->minutes();
        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', true)
            ->assertJsonPath('data.last_checked_at', $before->last_checked_at->toJSON());

        $milk = $this->milk->fresh();
        $this->assertTrue($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->equalTo($before->last_checked_at));
        $this->assertSame($this->user->id, $milk->checked_by);
        $this->assertNull($milk->previous_checked_at);
        $this->assertNull($milk->unchecked_at);
        $this->assertSame(1, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
    }

    public function test_「元に戻す」の後に1件ずつ外して付け直す1分のルールは、今までどおり(): void
    {
        $before = $this->milk->fresh();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();
        $patch = fn (array $body) => $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", $body)->assertOk();

        // 戻した後に手でチェック（新しい購入）→ 1分以内に外す：押し間違いとして前の記録へ戻す（D-122）
        $patch(['is_checked' => true]);
        $this->travel(30)->seconds();
        $patch(['is_checked' => false]);
        $milk = $this->milk->fresh();
        $this->assertTrue($milk->last_checked_at->equalTo($before->last_checked_at));
        $this->assertSame(1, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());

        // 1件ずつ外して1分以内に付け直す：前の記録のまま（D-245）
        $patch(['is_checked' => true]);
        $this->travel(2)->minutes();
        $patch(['is_checked' => false]);
        $this->travel(30)->seconds();
        $patch(['is_checked' => true]);
        $this->assertSame(2, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
    }

    /**
     * D-272：取り消せないときは何も変えず、新しい購入としても記録しない。
     *
     * @param  \Closure(self, PackingListItem, User): void  $arrange
     */
    #[DataProvider('undoRefusals')]
    public function test_「元に戻す」は、戻した直後のままでなければ何も変えない(\Closure $arrange, bool $checked): void
    {
        $other = User::factory()->create();
        $this->list->members()->create(['user_id' => $other->id]);
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();
        $arrange($this, $this->milk, $other);
        $before = $this->milk->fresh();
        $checks = PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count();

        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', $checked);

        $milk = $this->milk->fresh();
        $this->assertSame($checked, $milk->is_checked);
        $this->assertEquals($before->last_checked_at, $milk->last_checked_at);
        $this->assertEquals($before->previous_checked_at, $milk->previous_checked_at);
        $this->assertSame($before->checked_by, $milk->checked_by);
        $this->assertEquals($before->unchecked_at, $milk->unchecked_at);
        $this->assertSame($before->edited_by, $milk->edited_by);
        $this->assertSame($checks, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
    }

    /**
     * @return array<string, array{\Closure(self, PackingListItem, User): void, bool}>
     */
    public static function undoRefusals(): array
    {
        return [
            'ほかのメンバーが先にチェックした（その人の購入を残す）' => [
                fn (self $test, PackingListItem $milk, User $other) => $test->actingAsUser($other)
                    ->patchJson("/api/items/{$milk->id}", ['is_checked' => true])->assertOk(),
                true,
            ],
            'ほかのメンバーがチェックして、1分たってから外した' => [
                function (self $test, PackingListItem $milk, User $other) {
                    $test->actingAsUser($other)->patchJson("/api/items/{$milk->id}", ['is_checked' => true])->assertOk();
                    $test->travel(2)->minutes();
                    $test->actingAsUser($other)->patchJson("/api/items/{$milk->id}", ['is_checked' => false])->assertOk();
                },
                false,
            ],
            'ほかのメンバーが名前を変えた' => [
                fn (self $test, PackingListItem $milk, User $other) => $test->actingAsUser($other)
                    ->patchJson("/api/items/{$milk->id}", ['name' => '牛乳（特売）'])->assertOk(),
                false,
            ],
            'ほかのメンバーが戻した項目' => [
                fn (self $test, PackingListItem $milk, User $other) => $milk->forceFill(['edited_by' => $other->id])->save(),
                false,
            ],
        ];
    }

    public function test_一度もチェックしていない項目に「元に戻す」を送っても、チェックを付けない(): void
    {
        $item = PackingListItem::factory()->for($this->list)->create(['name' => 'パン', 'sort_order' => 9]);
        $item->forceFill(['edited_by' => $this->user->id])->save();

        $this->actingAsUser($this->user)->patchJson("/api/items/{$item->id}", ['is_checked' => true, 'undo_reuse' => true])
            ->assertOk()
            ->assertJsonPath('data.is_checked', false);

        $this->assertNull($item->fresh()->last_checked_at);
        $this->assertSame(0, PackingListItemCheck::where('packing_list_item_id', $item->id)->count());
    }

    /**
     * V-09・D-272：undo_reuse は JSON の true/false だけで、is_checked と一緒に送る。true は付けるときだけ。
     *
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidUndoBodies')]
    public function test_「元に戻す」の印が正しくなければ422で、何も変えない(array $body): void
    {
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();

        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", $body)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.undo_reuse.0', 'チェック状態が正しくありません。もう一度操作してください。');

        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function invalidUndoBodies(): array
    {
        return [
            '文字列' => [['is_checked' => true, 'undo_reuse' => 'true']],
            '1' => [['is_checked' => true, 'undo_reuse' => 1]],
            'null' => [['is_checked' => true, 'undo_reuse' => null]],
            '外すときにtrue' => [['is_checked' => false, 'undo_reuse' => true]],
            'is_checkedなし' => [['undo_reuse' => true]],
            'is_checkedなしでfalse' => [['undo_reuse' => false]],
        ];
    }

    public function test_undo_reuseがfalseなら、ふつうのチェックとして記録する(): void
    {
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();

        $this->actingAsUser($this->user)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true, 'undo_reuse' => false])->assertOk();

        $this->assertTrue($this->milk->fresh()->last_checked_at->isAfter(now()->subMinute()));
        $this->assertSame(2, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
    }

    public function test_よく使う項目と一緒に選ぶと、1回で追加と戻しを行う(): void
    {
        $saved = SavedItem::factory()->for($this->user)->create(['name' => '豆腐', 'category_id' => $this->categoryId('買い物')]);

        $response = $this->bulk(['saved_item_ids' => [$saved->id], 'item_ids' => [$this->egg->id, $this->milk->id], 'base_revision' => 3]);

        $response->assertCreated()
            ->assertJsonPath('data.grouping_revision', 4)
            ->assertJsonPath('data.items.0.name', '豆腐')
            // 戻した持ち物は表示順（全体の順番）で返す
            ->assertJsonPath('data.unchecked_items.*.name', ['牛乳', '卵']);
        $this->assertSame(3, $this->list->items()->count());
        $this->assertFalse($this->milk->fresh()->is_checked);
        $this->assertFalse($this->egg->fresh()->is_checked);
    }

    public function test_戻すだけなら、古いrevisionでも断らない(): void
    {
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 1])->assertCreated();

        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    public function test_追加もするときに古いrevisionなら409で、戻しもしない(): void
    {
        $saved = SavedItem::factory()->for($this->user)->create(['category_id' => $this->categoryId('買い物')]);

        $this->bulk(['saved_item_ids' => [$saved->id], 'item_ids' => [$this->milk->id], 'base_revision' => 2])
            ->assertStatus(409)
            ->assertJsonPath('code', 'grouping_conflict');

        $this->assertTrue($this->milk->fresh()->is_checked);
        $this->assertSame(2, $this->list->items()->count());
    }

    public function test_すでに外れている持ち物は何も変えず、そのまま返す(): void
    {
        $other = User::factory()->create();
        $this->list->members()->create(['user_id' => $other->id]);
        $this->milk->forceFill(['is_checked' => false, 'edited_by' => $other->id])->save();

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonPath('data.unchecked_items.0.is_checked', false);

        // 二人が同時に戻しても、最初に戻した人のまま
        $this->assertSame($other->id, $this->milk->fresh()->edited_by);
    }

    public function test_共同編集のメンバーも戻せて、戻した人を最後に追加した人にする(): void
    {
        $owner = User::factory()->create(['display_name' => 'おかあさん']);
        $member = User::factory()->create(['display_name' => 'たろう']);
        $list = PackingList::factory()->for($owner)->create(['category_id' => $this->categoryId('買い物')]);
        $list->members()->create(['user_id' => $member->id]);
        $item = $this->checkedItem('牛乳', 3, list: $list);
        $item->forceFill(['checked_by' => $owner->id, 'edited_by' => $owner->id])->save();
        [$mother, $taro] = $this->memberNames($owner, $member);

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$item->id], 'base_revision' => 0], $member, $list)
            ->assertCreated()
            // D-223：未チェックの行の丸は「たろうが追加・編集」。チェックした人（前回）はそのまま
            ->assertJsonPath('data.unchecked_items.0.edited_by', $taro)
            ->assertJsonPath('data.unchecked_items.0.checked_by', $mother);

        $this->assertFalse($item->fresh()->is_checked);
        $this->assertSame($member->id, $item->fresh()->edited_by);
    }

    public function test_戻すだけなら、追加の回数に数えない(): void
    {
        $this->useItemAdditions($this->user, 1000);

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id, $this->egg->id], 'base_revision' => 3])->assertCreated();

        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_ほかのリスト・削除済み・存在しない・ほかの人の自分だけのグループの持ち物なら422で、何も変えない(): void
    {
        $saved = SavedItem::factory()->for($this->user)->create(['category_id' => $this->categoryId('買い物')]);
        $otherList = PackingList::factory()->for($this->user)->create();
        $elsewhere = $this->checkedItem('ほかのリスト', 2, list: $otherList);
        $deleted = $this->checkedItem('削除済み', 2);
        $deleted->delete();
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $private = PackingListGroup::factory()->for($this->list)->make(['name' => '自分用', 'sort_order' => 1]);
        $private->private_user_id = $member->id;
        $private->save();
        $hidden = $this->checkedItem('ほかの人の', 2, $private);

        foreach ([$elsewhere->id, $deleted->id, 999999, $hidden->id] as $invalidId) {
            $response = $this->bulk(['saved_item_ids' => [$saved->id], 'item_ids' => [$this->milk->id, $invalidId], 'base_revision' => 3])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'validation_error');
            $this->assertSame(['追加する項目を選び直してください。'], $response->json('errors.item_ids'));
        }

        $this->assertTrue($this->milk->fresh()->is_checked);
        $this->assertSame(0, $this->list->items()->where('name', $saved->name)->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_ほかの人の自分だけのグループの持ち物も、本人なら戻せる(): void
    {
        $private = PackingListGroup::factory()->for($this->list)->make(['name' => '自分用', 'sort_order' => 1]);
        $private->private_user_id = $this->user->id;
        $private->save();
        $mine = $this->checkedItem('自分の', 2, $private);

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$mine->id], 'base_revision' => 3])->assertCreated();

        $this->assertFalse($mine->fresh()->is_checked);
    }

    public function test_画面が見た後にほかのメンバーが買っていた持ち物は戻さず、ほかの持ち物は戻す(): void
    {
        $saved = SavedItem::factory()->for($this->user)->create(['name' => '豆腐', 'category_id' => $this->categoryId('買い物')]);
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        // 自分の画面が見ている記録（牛乳は6日前、卵は1日前）
        $seenMilk = $this->milk->fresh()->last_checked_at->toJSON();
        $seenEgg = $this->egg->fresh()->last_checked_at->toJSON();

        // その後、家族が牛乳をリストへ戻して買った（自分の画面にはまだ届いていない）
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3], $family)->assertCreated();
        $this->actingAsUser($family)->patchJson("/api/items/{$this->milk->id}", ['is_checked' => true])->assertOk();
        $bought = $this->milk->fresh();

        $response = $this->bulk([
            'saved_item_ids' => [$saved->id],
            'item_ids' => [$this->egg->id, $this->milk->id],
            'item_last_checked_ats' => [$seenEgg, $seenMilk],
            'base_revision' => 3,
        ]);

        // 牛乳だけを戻さず、卵と、一緒に選んだお気に入りはそのまま追加する（全体を断らない）
        $response->assertCreated()
            ->assertJsonPath('data.items.0.name', '豆腐')
            ->assertJsonPath('data.unchecked_items.*.name', ['牛乳', '卵'])
            ->assertJsonPath('data.unchecked_items.*.is_checked', [true, false])
            // 画面が新しい記録へ替えられるよう、買われた後の日時を返す
            ->assertJsonPath('data.unchecked_items.0.last_checked_at', $bought->last_checked_at->toJSON());

        $milk = $this->milk->fresh();
        $this->assertTrue($milk->is_checked);
        $this->assertTrue($milk->last_checked_at->equalTo($bought->last_checked_at));
        $this->assertSame($family->id, $milk->checked_by);
        // 戻していないので、最後に追加した人（「元に戻す」ができる人）も家族のまま
        $this->assertSame($family->id, $milk->edited_by);
        $this->assertSame(2, PackingListItemCheck::where('packing_list_item_id', $this->milk->id)->count());
        $this->assertFalse($this->egg->fresh()->is_checked);
        $this->assertSame($this->user->id, $this->egg->fresh()->edited_by);
    }

    public function test_買われた後の記録を見てから送り直せば、戻せる(): void
    {
        $seen = $this->milk->fresh()->last_checked_at->toJSON();
        $this->milk->forceFill(['previous_checked_at' => $this->milk->last_checked_at, 'last_checked_at' => now()])->save();

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'item_last_checked_ats' => [$seen], 'base_revision' => 3])
            ->assertCreated()->assertJsonPath('data.unchecked_items.0.is_checked', true);
        $this->assertTrue($this->milk->fresh()->is_checked);

        // 画面が新しい記録（今日）を出した後に選び直したとき
        $latest = $this->milk->fresh()->last_checked_at->toJSON();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'item_last_checked_ats' => [$latest], 'base_revision' => 3])
            ->assertCreated()->assertJsonPath('data.unchecked_items.0.is_checked', false);
        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    /**
     * @return array<string, array{int, string, bool}>
     */
    public static function seenTimes(): array
    {
        return [
            '同じ日時（API が返した形）' => [0, 'Y-m-d\TH:i:s.u\Z', true],
            '同じ日時（ミリ秒までの書き方）' => [0, 'Y-m-d\TH:i:s.v\Z', true],
            '同じ日時（秒までの書き方）' => [0, 'Y-m-d\TH:i:s\Z', true],
            // 幅を持たせない：1秒でも後の購入は戻さない（戻してすぐ買い直したときも）
            '今の記録が1秒だけ新しい' => [1, 'Y-m-d\TH:i:s.u\Z', false],
            '今の記録が30秒新しい' => [30, 'Y-m-d\TH:i:s.u\Z', false],
            // 押し間違いの取り消し（D-122）で、記録が見ていた日時より前に戻っている
            '見ていた日時のほうが新しい' => [-30, 'Y-m-d\TH:i:s.u\Z', true],
        ];
    }

    #[DataProvider('seenTimes')]
    public function test_見ていた日時より今の記録が新しいときだけ、幅を持たせずに戻さない(int $secondsBefore, string $format, bool $returned): void
    {
        $this->freezeSecond();
        $this->milk->forceFill(['last_checked_at' => now()])->save();
        $seen = now()->subSeconds($secondsBefore)->utc()->format($format);

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'item_last_checked_ats' => [$seen], 'base_revision' => 3])
            ->assertCreated();

        $this->assertSame(! $returned, $this->milk->fresh()->is_checked);
    }

    public function test_見ていた日時を送らない・nullの持ち物は、今までどおり比べずに戻す(): void
    {
        $this->milk->forceFill(['last_checked_at' => now()])->save();
        $this->egg->forceFill(['last_checked_at' => now()])->save();
        $old = now()->subDays(6)->toJSON();

        // 開いたままの旧画面は、見ていた日時を送らない
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'base_revision' => 3])->assertCreated();
        $this->assertFalse($this->milk->fresh()->is_checked);

        $this->milk->forceFill(['is_checked' => true])->save();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id, $this->egg->id], 'item_last_checked_ats' => [null, $old], 'base_revision' => 3])
            ->assertCreated();
        $this->assertFalse($this->milk->fresh()->is_checked);
        $this->assertTrue($this->egg->fresh()->is_checked);

        $this->milk->forceFill(['is_checked' => true])->save();
        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'item_last_checked_ats' => null, 'base_revision' => 3])->assertCreated();
        $this->assertFalse($this->milk->fresh()->is_checked);
    }

    public function test_見た後に買われてから、また戻されていた持ち物は何も変えない(): void
    {
        $family = User::factory()->create();
        $this->list->members()->create(['user_id' => $family->id]);
        $seen = $this->milk->fresh()->last_checked_at->toJSON();
        $this->milk->forceFill(['is_checked' => false, 'last_checked_at' => now(), 'edited_by' => $family->id])->save();

        $this->bulk(['saved_item_ids' => [], 'item_ids' => [$this->milk->id], 'item_last_checked_ats' => [$seen], 'base_revision' => 3])
            ->assertCreated()->assertJsonPath('data.unchecked_items.0.is_checked', false);

        $this->assertSame($family->id, $this->milk->fresh()->edited_by);
    }

    /**
     * @return array<string, array{\Closure(self): array<string, mixed>, string}>
     */
    public static function invalidBodies(): array
    {
        $none = '追加する項目を1件以上選択してください。';
        $choose = '追加する項目を選び直してください。';

        return [
            '3つとも空' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => [], 'item_ids' => [], 'base_revision' => 3], $none],
            '戻す項目がnullで候補も空' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => null, 'base_revision' => 3], $none],
            '戻す項目が配列でない' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => $t->milk->id, 'base_revision' => 3], $choose],
            '戻す項目の重複' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id, $t->milk->id], 'base_revision' => 3], $choose],
            '戻す項目が数字の文字列' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [(string) $t->milk->id], 'base_revision' => 3], $choose],
            '戻す項目が0' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [0], 'base_revision' => 3], $choose],
            '戻す項目が2001個' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => range(1, 2001), 'base_revision' => 3], $choose],
            'saved_item_idsのキーなし' => [fn (self $t) => ['item_ids' => [$t->milk->id], 'base_revision' => 3], $choose],
            // D-280：見ていた前回のチェックの日時（item_last_checked_ats）
            '見ていた日時が配列でない' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => '2026-12-25T01:02:03.000000Z', 'base_revision' => 3], $choose],
            '見ていた日時がキー付き' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => [$t->milk->id => '2026-12-25T01:02:03.000000Z'], 'base_revision' => 3], $choose],
            '見ていた日時の数が少ない' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id, $t->egg->id], 'item_last_checked_ats' => ['2026-12-25T01:02:03.000000Z'], 'base_revision' => 3], $choose],
            '見ていた日時の数が多い' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => [null, null], 'base_revision' => 3], $choose],
            '戻す項目なしで見ていた日時だけ' => [fn (self $t) => ['saved_item_ids' => [SavedItem::factory()->for($t->user)->create()->id], 'item_last_checked_ats' => [null], 'base_revision' => 3], $choose],
            '見ていた日時が数字' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => [1766624523], 'base_revision' => 3], $choose],
            '見ていた日時が日本時間の書き方' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => ['2026-12-25 10:02:03'], 'base_revision' => 3], $choose],
            '見ていた日時が日付でない' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => ['tomorrow'], 'base_revision' => 3], $choose],
            '見ていた日時がない日付' => [fn (self $t) => ['saved_item_ids' => [], 'item_ids' => [$t->milk->id], 'item_last_checked_ats' => ['2026-02-30T01:02:03.000000Z'], 'base_revision' => 3], $choose],
        ];
    }

    /**
     * @param  \Closure(self): array<string, mixed>  $body
     */
    #[DataProvider('invalidBodies')]
    public function test_入力が正しくなければ422で、何も変えない(\Closure $body, string $message): void
    {
        $response = $this->bulk($body($this))
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        $this->assertContains($message, Arr::flatten($response->json('errors')));
        $this->assertTrue($this->milk->fresh()->is_checked);
        $this->assertTrue($this->egg->fresh()->is_checked);
    }
}
