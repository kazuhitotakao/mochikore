<?php

namespace Tests\Feature\SavedGroups;

use App\Enums\GroupCheckMode;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\SavedGroup;
use App\Models\SavedItem;
use App\Models\User;
use Illuminate\Support\Arr;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * API-34 よく使うグループから一括追加（F-22・F-28、V-12・V-13、D-161・D-172）。
 * よく使う項目だけの追加は tests/Feature/SavedItems/BulkAddItemsTest.php。
 */
class BulkAddSavedGroupsTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    private SavedGroup $toiletries;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
        $this->toiletries = $this->savedGroup('洗面用具', ['歯ブラシ', 'タオル']);
    }

    /**
     * @param  list<string>  $itemNames
     */
    private function savedGroup(string $name, array $itemNames, string $category = '旅行・お泊まり', GroupCheckMode $checkMode = GroupCheckMode::Normal, ?User $user = null): SavedGroup
    {
        $savedGroup = SavedGroup::factory()->for($user ?? $this->user)->create([
            'name' => $name,
            'category_id' => $this->categoryId($category),
            'check_mode' => $checkMode,
        ]);
        $savedGroup->items()->createMany(array_map(
            fn (string $itemName, int $index) => ['name' => $itemName, 'sort_order' => $index],
            $itemNames,
            array_keys($itemNames),
        ));

        return $savedGroup;
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function bulk(array $body): TestResponse
    {
        return $this->actingAsUser($this->user)->postJson("/api/lists/{$this->list->id}/items/bulk", $body);
    }

    /**
     * @return array<string, list<string>>
     */
    private function namesByGroup(): array
    {
        $groups = $this->list->groups()->pluck('name', 'id');

        return $this->list->items()->orderBy('sort_order')->get()
            ->groupBy(fn (PackingListItem $item) => $item->group_id === null ? '未分類' : $groups[$item->group_id])
            ->map(fn ($items) => $items->pluck('name')->all())
            ->all();
    }

    public function test_名前付きグループの最後に作り、中の項目を未チェックで入れる(): void
    {
        // D-248：repeat が残っていた候補から足しても、グループは normal で作り、中の項目を繰り返し利用にする
        $repeat = $this->savedGroup('いつもの', ['ハンカチ'], checkMode: GroupCheckMode::Repeat);
        $clothes = PackingListGroup::factory()->for($this->list)->create(['name' => '衣類', 'sort_order' => 0]);
        PackingListItem::factory()->for($this->list)->create(['name' => 'シャツ', 'group_id' => $clothes->id, 'sort_order' => 4]);

        $response = $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$repeat->id, $this->toiletries->id], 'base_revision' => 3]);

        $created = $this->list->groups()->orderBy('sort_order')->get()->slice(1)->values();
        $added = $this->list->items()->where('sort_order', '>', 4)->orderBy('sort_order')->get();
        $item = fn (int $index, int $groupId, int $sortOrder) => [
            'id' => $added[$index]->id, 'name' => $added[$index]->name, 'memo' => null, 'group_id' => $groupId, 'above_group_id' => null,
            'sort_order' => $sortOrder, 'is_checked' => false, 'is_hidden' => false, 'last_checked_at' => null, 'previous_checked_at' => null,
            // D-130・D-223：個人用のリストでは、チェックした人・足した人を返さない
            'checked_by' => null, 'edited_by' => null,
        ];
        // 選んだ順に作り、グループの中は保存した順
        $response->assertCreated()->assertExactJson([
            'data' => [
                'grouping_revision' => 4,
                'groups' => [
                    ['id' => $created[0]->id, 'name' => 'いつもの', 'sort_order' => 1, 'check_mode' => 'normal', 'is_hidden' => false],
                    ['id' => $created[1]->id, 'name' => '洗面用具', 'sort_order' => 2, 'check_mode' => 'normal', 'is_hidden' => false],
                ],
                'items' => [
                    $item(0, $created[0]->id, 5),
                    $item(1, $created[1]->id, 6),
                    $item(2, $created[1]->id, 7),
                ],
                'unchecked_items' => [],
                'reused_items' => [],
                // D-293：隠したグループの中から戻した項目はない
                'reopened_groups' => [],
                'hidden_item_ids' => [],
            ],
        ]);
        $this->assertSame(['ハンカチ', '歯ブラシ', 'タオル'], $added->pluck('name')->all());
        // D-66：保存元は変えない。D-24：一覧の上に戻る
        $this->assertSame(2, $this->toiletries->items()->count());
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
    }

    public function test_よく使う項目と一緒に選ぶと、項目は未分類の最後に、1回でまとめて入れる(): void
    {
        $milk = SavedItem::factory()->for($this->user)->create(['name' => '牛乳']);

        $this->bulk(['saved_item_ids' => [$milk->id], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonPath('data.grouping_revision', 4);

        $this->assertSame(['未分類' => ['牛乳'], '洗面用具' => ['歯ブラシ', 'タオル']], $this->namesByGroup());
    }

    public function test_前に覚えた繰り返し利用の設定は、同じ名前の既存グループへ足すときも写さない(): void
    {
        // D-264：繰り返し利用の設定はやめた（よく使うグループの列には残るが使わない）
        $existing = PackingListGroup::factory()->for($this->list)->create(['name' => $this->toiletries->name]);
        $this->toiletries->items()->where('name', 'タオル')->update(['is_repeating' => true]);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])
            ->assertCreated()->assertJsonPath('data.groups', [])
            ->assertJsonMissingPath('data.items.1.is_repeating')
            ->assertJsonPath('data.items.1.group_id', $existing->id)
            ->assertJsonPath('data.items.1.is_checked', false);
        $this->assertDatabaseMissing('packing_list_items', ['is_repeating' => true]);
    }

    public function test_同じ名前のグループがあれば、その最後に足し、グループの種類は変えない(): void
    {
        // D-172：貼り付けてまとめて追加（API-74）と同じ決まり。同じ名前の項目も足す
        $existing = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面用具', 'check_mode' => GroupCheckMode::Repeat]);
        PackingListItem::factory()->for($this->list)->create(['name' => 'タオル', 'group_id' => $existing->id, 'sort_order' => 0]);
        PackingListItem::factory()->for($this->list)->create(['name' => '本', 'sort_order' => 1]);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonPath('data.groups', [])
            ->assertJsonCount(2, 'data.items');

        $this->assertSame(1, $this->list->groups()->count());
        $this->assertSame(GroupCheckMode::Repeat, $existing->fresh()->check_mode);
        $this->assertSame(['洗面用具' => ['タオル', '歯ブラシ', 'タオル'], '未分類' => ['本']], $this->namesByGroup());
    }

    public function test_空だった同じ名前のグループに入れたら、空のときのチェックを外す(): void
    {
        // D-106
        $existing = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面用具', 'is_checked' => true]);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])->assertCreated();

        $this->assertFalse($existing->fresh()->is_checked);
    }

    public function test_中の項目が0件なら空のグループを作る(): void
    {
        // D-172：グループ整理（SC-09）で保存したもの・今までに保存したもの
        $empty = $this->savedGroup('冷蔵', []);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$empty->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonPath('data.groups.0.name', '冷蔵')
            ->assertJsonPath('data.items', []);

        $this->assertSame(['冷蔵'], $this->list->groups()->pluck('name')->all());
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_別のカテゴリーの同じ名前を2つ選ぶと、1つのグループにまとめる(): void
    {
        $other = $this->savedGroup('洗面用具', ['石けん'], '買い物', GroupCheckMode::Repeat);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id, $other->id], 'base_revision' => 3])
            ->assertCreated()
            ->assertJsonCount(1, 'data.groups')
            // 設定は先に選んだもの
            ->assertJsonPath('data.groups.0.check_mode', 'normal');

        $this->assertSame(['洗面用具' => ['歯ブラシ', 'タオル', '石けん']], $this->namesByGroup());
    }

    public function test_グループが20個を超えるなら422で、何も足さない(): void
    {
        PackingListGroup::factory()->count(19)->for($this->list)->sequence(fn ($sequence) => ['name' => "グループ{$sequence->index}", 'sort_order' => $sequence->index])->create();
        $other = $this->savedGroup('冷蔵', ['牛乳']);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id, $other->id], 'base_revision' => 3])
            ->assertUnprocessable()
            ->assertJsonPath('errors._form', ['グループは20個までです。']);

        $this->assertSame(19, $this->list->groups()->count());
        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
        $this->assertSame(0, $this->itemAdditions($this->user));

        // 同じ名前のグループに足す分は数えない
        PackingListGroup::factory()->for($this->list)->create(['name' => '洗面用具', 'sort_order' => 19]);
        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])->assertCreated();
    }

    public function test_21個選ぶと422で、選び直しではなくグループの数を案内する(): void
    {
        $ids = array_map(fn (int $index) => $this->savedGroup("グループ{$index}", [])->id, range(1, 21));

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => $ids, 'base_revision' => 3])
            ->assertUnprocessable()
            ->assertJsonPath('errors._form', ['グループは20個までです。']);

        $this->assertSame(0, $this->list->groups()->count());
    }

    public function test_他人の・存在しないよく使うグループが1つでもあれば422で、全部追加しない(): void
    {
        $others = $this->savedGroup('ほかの人', ['石けん'], user: User::factory()->create());

        foreach ([$others->id, 999999] as $invalidId) {
            $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id, $invalidId], 'base_revision' => 3])
                ->assertUnprocessable()
                ->assertJsonPath('errors.saved_group_ids', ['追加する項目を選び直してください。']);
        }

        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_古いrevisionなら409で、何も追加しない(): void
    {
        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 2])
            ->assertConflict()
            ->assertJsonPath('code', 'grouping_conflict');

        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_中の項目も件数に数え、追加後に2000件を超えるなら422で何も足さない(): void
    {
        $this->fillItems($this->list, 1999);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'item_limit_reached');

        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(1999, $this->list->items()->count());
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_中の項目も件数に数え、1時間に1000件を超えるなら429で何も足さない(): void
    {
        // D-97
        $this->useItemAdditions($this->user, 999);

        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 3])
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests');

        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(999, $this->itemAdditions($this->user));

        // 中の項目が1件なら、ちょうど1000件で足せる
        $cold = $this->savedGroup('冷蔵', ['牛乳']);
        $this->bulk(['saved_item_ids' => [], 'saved_group_ids' => [$cold->id], 'base_revision' => 3])->assertCreated();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    /**
     * @return array<string, array{\Closure(self): array<string, mixed>, string}>
     */
    public static function invalidBodies(): array
    {
        $none = '追加する項目を1件以上選択してください。';
        $choose = '追加する項目を選び直してください。';

        return [
            '両方とも空の配列' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => [], 'base_revision' => 3], $none],
            'グループだけで項目のキーなし' => [fn (self $t) => ['saved_group_ids' => [$t->toiletries->id], 'base_revision' => 3], $choose],
            'グループがnull' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => null, 'base_revision' => 3], $none],
            'グループが配列でない' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => $t->toiletries->id, 'base_revision' => 3], $choose],
            'グループの重複' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => [$t->toiletries->id, $t->toiletries->id], 'base_revision' => 3], $choose],
            'グループが数字の文字列' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => [(string) $t->toiletries->id], 'base_revision' => 3], $choose],
            'グループが0' => [fn (self $t) => ['saved_item_ids' => [], 'saved_group_ids' => [0], 'base_revision' => 3], $choose],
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
        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
    }

    public function test_共同編集のメンバーも、自分のよく使うグループから足せる(): void
    {
        // D-119：中身の操作なのでメンバーも使える。足せるのは本人のよく使うグループだけ
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $mine = $this->savedGroup('冷蔵', ['牛乳'], user: $member);

        $this->actingAsUser($member)
            ->postJson("/api/lists/{$this->list->id}/items/bulk", ['saved_item_ids' => [], 'saved_group_ids' => [$mine->id], 'base_revision' => 3])
            ->assertCreated();
        $this->actingAsUser($member)
            ->postJson("/api/lists/{$this->list->id}/items/bulk", ['saved_item_ids' => [], 'saved_group_ids' => [$this->toiletries->id], 'base_revision' => 4])
            ->assertUnprocessable()
            ->assertJsonPath('errors.saved_group_ids', ['追加する項目を選び直してください。']);

        $this->assertSame(['冷蔵' => ['牛乳']], $this->namesByGroup());
        $this->assertSame(1, $this->itemAdditions($member));
    }
}
