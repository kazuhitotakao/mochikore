<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * API-74 貼り付けた文から、グループと項目をまとめて追加する（F-40、D-161、V-34）。
 */
class PasteItemsTest extends ListApiTestCase
{
    private User $user;

    private PackingList $list;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->list = PackingList::factory()->for($this->user)->create([
            'grouping_revision' => 3,
            'updated_at' => now()->subDay(),
        ]);
    }

    protected function actingAsUser(User $user): static
    {
        $this->app['auth']->forgetGuards();

        return parent::actingAsUser($user);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function paste(array $body, ?PackingList $list = null, ?User $user = null): TestResponse
    {
        $list ??= $this->list;

        return $this->actingAsUser($user ?? $this->user)->postJson("/api/lists/{$list->id}/items/paste", $body);
    }

    public function test_グループに入れない項目は末尾へ、新しいグループは最後に作り、同じ名前のグループにはその最後へ入れて201で返す(): void
    {
        $clothes = PackingListGroup::factory()->for($this->list)->create(['name' => '衣類', 'sort_order' => 0]);
        $wash = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 1]);
        $shirt = PackingListItem::factory()->for($this->list)->create(['name' => 'Tシャツ', 'sort_order' => 1, 'group_id' => $clothes->id, 'is_checked' => true]);
        PackingListItem::factory()->for($this->list)->create(['name' => '財布', 'sort_order' => 4]);

        $response = $this->paste([
            'items' => ['1泊の旅行', 'スマホの充電器（タイプC）'],
            'groups' => [
                ['name' => '衣類', 'items' => ['靴下', 'パジャマ']],
                ['name' => '薬', 'items' => ['胃薬']],
                ['name' => '書類', 'items' => []],
            ],
        ]);

        $groups = $this->list->groups()->orderBy('sort_order')->get();
        $medicine = $groups[2];
        $papers = $groups[3];
        $added = $this->list->items()->where('sort_order', '>=', 5)->orderBy('sort_order')->get();
        $item = fn (int $index, string $name, ?int $groupId) => [
            'id' => $added[$index]->id, 'name' => $name, 'memo' => null, 'group_id' => $groupId,
            'sort_order' => 5 + $index, 'is_checked' => false, 'last_checked_at' => null,
        ];
        $response->assertCreated()->assertExactJson([
            'data' => [
                'grouping_revision' => 4,
                // 新しく作ったグループだけを、送った順に名前付きグループの最後へ（sort_order は続き）
                'groups' => [
                    ['id' => $medicine->id, 'name' => '薬', 'sort_order' => 2, 'check_mode' => 'normal'],
                    ['id' => $papers->id, 'name' => '書類', 'sort_order' => 3, 'check_mode' => 'normal'],
                ],
                // items → groups の順に、送った順で全体の最後から
                'items' => [
                    $item(0, '1泊の旅行', null),
                    $item(1, 'スマホの充電器（タイプC）', null),
                    $item(2, '靴下', $clothes->id),
                    $item(3, 'パジャマ', $clothes->id),
                    $item(4, '胃薬', $medicine->id),
                ],
            ],
        ]);

        // 今あるグループ・項目は変えない。同じ名前のグループは作らない
        $this->assertSame(['衣類', '洗面', '薬', '書類'], $groups->pluck('name')->all());
        $this->assertSame(1, $wash->fresh()->sort_order);
        $this->assertTrue($shirt->fresh()->is_checked);
        $this->assertSame(1, $shirt->fresh()->sort_order);
        // D-24：追加したリストは一覧の上に戻る
        $this->assertTrue($this->list->fresh()->updated_at->isAfter(now()->subMinute()));
        // D-97：足した項目の件数で数える（空のグループは数えない）
        $this->assertSame(5, $this->itemAdditions($this->user));
    }

    public function test_同じ名前かは完全一致で比べ、大文字・小文字が違えば別のグループにする(): void
    {
        $upper = PackingListGroup::factory()->for($this->list)->create(['name' => 'ABC', 'sort_order' => 0]);

        $this->paste(['items' => [], 'groups' => [['name' => 'abc', 'items' => ['ペン']]]])->assertCreated();

        $this->assertSame(['ABC', 'abc'], $this->list->groups()->orderBy('sort_order')->pluck('name')->all());
        $this->assertSame(0, PackingListItem::where('group_id', $upper->id)->count());
    }

    public function test_空だったグループに項目が入ったら、空のときのチェックの記録を外す(): void
    {
        // D-106：空のままのグループのチェックは変えない
        $filled = PackingListGroup::factory()->for($this->list)->create(['name' => '衣類', 'sort_order' => 0, 'is_checked' => true]);
        $stillEmpty = PackingListGroup::factory()->for($this->list)->create(['name' => '洗面', 'sort_order' => 1, 'is_checked' => true]);

        $this->paste(['items' => [], 'groups' => [
            ['name' => '衣類', 'items' => ['靴下']],
            ['name' => '洗面', 'items' => []],
        ]])->assertCreated()->assertJsonPath('data.groups', []);

        $this->assertFalse($filled->fresh()->is_checked);
        $this->assertTrue($stillEmpty->fresh()->is_checked);
    }

    public function test_グループが今あるものと合わせて20個を超えるなら422で、何も追加しない(): void
    {
        foreach (range(0, 18) as $order) {
            PackingListGroup::factory()->for($this->list)->create(['name' => 'グループ'.$order, 'sort_order' => $order]);
        }

        // 同じ名前の今あるグループは数えない（19個＋新しい1個で20個）
        $this->paste(['items' => [], 'groups' => [
            ['name' => 'グループ0', 'items' => ['A']],
            ['name' => '新しいグループ', 'items' => ['B']],
        ]])->assertCreated();

        $this->paste(['items' => ['C'], 'groups' => [['name' => 'もう1つ', 'items' => ['D']]]])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors._form', ['グループは20個までです。']);

        $this->assertSame(20, $this->list->groups()->count());
        $this->assertSame(2, $this->list->items()->count());
        $this->assertSame(4, $this->list->fresh()->grouping_revision);
        $this->assertSame(2, $this->itemAdditions($this->user));
    }

    public function test_追加後に2000件を超えるなら422で、1件も追加しない(): void
    {
        // D-97・C-05
        $this->fillItems($this->list, 1999);

        $this->paste(['items' => ['A'], 'groups' => [['name' => '新しいグループ', 'items' => ['B']]]])
            ->assertUnprocessable()
            ->assertExactJson(['message' => '1つのリストに入れられる項目は2,000件までです。', 'code' => 'item_limit_reached']);

        $this->assertSame(1999, $this->list->items()->count());
        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
        $this->assertSame(0, $this->itemAdditions($this->user));

        $this->paste(['items' => ['A'], 'groups' => []])->assertCreated();
        $this->assertSame(2000, $this->list->items()->count());
    }

    public function test_項目の件数で数え、1時間に1000件を超えるなら429で1件も追加しない(): void
    {
        // D-97・C-05
        $this->useItemAdditions($this->user, 999);

        $this->paste(['items' => ['A'], 'groups' => [['name' => '新しいグループ', 'items' => ['B']]]])
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests');

        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(999, $this->itemAdditions($this->user));

        $this->paste(['items' => ['A'], 'groups' => []])->assertCreated();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_項目は合わせて200件まで追加できる(): void
    {
        $names = array_map(fn (int $number) => '項目'.$number, range(1, 100));

        $this->paste(['items' => $names, 'groups' => [['name' => '新しいグループ', 'items' => $names]]])
            ->assertCreated()
            ->assertJsonCount(200, 'data.items');

        $this->assertSame(200, $this->list->items()->count());
    }

    /**
     * @return array<string, array{array<string, mixed>, string, string}>
     */
    public static function invalidBodies(): array
    {
        $invalid = '追加する項目の情報が正しくありません。もう一度貼り付けてください。';
        $undefined = 'この項目は送信できません。';
        $group = fn (array $overrides = []) => [...['name' => '衣類', 'items' => ['靴下']], ...$overrides];

        return [
            '何も送らない' => [[], 'items', $invalid],
            'itemsの省略' => [['groups' => []], 'items', $invalid],
            'itemsがnull' => [['items' => null, 'groups' => []], 'items', $invalid],
            'itemsが文字列' => [['items' => '牛乳', 'groups' => []], 'items', $invalid],
            'itemsがオブジェクト' => [['items' => ['a' => '牛乳'], 'groups' => []], 'items', $invalid],
            'groupsの省略' => [['items' => ['牛乳']], 'groups', $invalid],
            '項目もグループもない' => [['items' => [], 'groups' => []], 'items', '追加する項目がありません。'],
            '項目が合わせて201件' => [['items' => array_fill(0, 101, '牛乳'), 'groups' => [$group(['items' => array_fill(0, 100, '卵')])]], 'items', '一度に追加できるのは200件までです。'],
            '項目名が空' => [['items' => [''], 'groups' => []], 'items.0', '項目名を入力してください。'],
            '項目名が空白だけ' => [['items' => ['   '], 'groups' => []], 'items.0', '項目名を入力してください。'],
            '項目名が数値' => [['items' => [1], 'groups' => []], 'items.0', '項目名を文字で入力してください。'],
            '項目名が101文字' => [['items' => [str_repeat('あ', 101)], 'groups' => []], 'items.0', '項目名は100文字以内で入力してください。'],
            '項目名に改行' => [['items' => ["牛\n乳"], 'groups' => []], 'items.0', '項目名は改行せずに入力してください。'],
            '項目名にタブ' => [['items' => ["牛\t乳"], 'groups' => []], 'items.0', '項目名は改行せずに入力してください。'],
            'グループの中の項目名が空' => [['items' => [], 'groups' => [$group(['items' => ['']])]], 'groups.0.items.0', '項目名を入力してください。'],
            'グループの中の項目名が101文字' => [['items' => [], 'groups' => [$group(['items' => [str_repeat('あ', 101)]])]], 'groups.0.items.0', '項目名は100文字以内で入力してください。'],
            'グループがオブジェクトでない' => [['items' => [], 'groups' => ['衣類']], 'groups.0', $invalid],
            'グループの中のitemsの省略' => [['items' => [], 'groups' => [['name' => '衣類']]], 'groups.0.items', $invalid],
            'グループの中のitemsが文字列' => [['items' => [], 'groups' => [$group(['items' => '靴下'])]], 'groups.0.items', $invalid],
            'グループ名が空' => [['items' => [], 'groups' => [$group(['name' => ''])]], 'groups.0.name', 'グループ名を入力してください。'],
            'グループ名が101文字' => [['items' => [], 'groups' => [$group(['name' => str_repeat('あ', 101)])]], 'groups.0.name', 'グループ名は100文字以内で入力してください。'],
            'グループ名に改行' => [['items' => [], 'groups' => [$group(['name' => "衣\n類"])]], 'groups.0.name', 'グループ名は改行せずに入力してください。'],
            'グループ名が「未分類」' => [['items' => [], 'groups' => [$group(['name' => '未分類'])]], 'groups.0.name', 'このグループ名は使用できません。'],
            '送る中のグループ名が同じ' => [['items' => [], 'groups' => [$group(), $group()]], 'groups.1.name', '同じ名前のグループがあります。'],
            'グループが21個' => [['items' => [], 'groups' => array_map(fn (int $n) => ['name' => 'G'.$n, 'items' => []], range(1, 21))], 'groups', 'グループは20個までです。'],
            '定義していない項目' => [['items' => ['牛乳'], 'groups' => [], 'base_revision' => 3], 'base_revision', $undefined],
            'グループの中の定義していない項目' => [['items' => [], 'groups' => [$group(['check_mode' => 'repeat'])]], 'groups.0.check_mode', $undefined],
        ];
    }

    /**
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidBodies')]
    public function test_入力が正しくなければ422で、何も変えない(array $body, string $field, string $message): void
    {
        $response = $this->paste($body)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        // V-34：項目パスは items・items.0・groups.0.name・groups.0.items.0 など。C-04：先頭の1文
        $this->assertSame($message, $response->json('errors')[$field][0] ?? null, json_encode($response->json('errors'), JSON_UNESCAPED_UNICODE));
        $this->assertSame(0, $this->list->items()->count());
        $this->assertSame(0, $this->list->groups()->count());
        $this->assertSame(3, $this->list->fresh()->grouping_revision);
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_共同編集のメンバーも使え、ほかの人のリスト・存在しないリストは404(): void
    {
        // D-119：中身の操作なので、メンバーは所有者と同じように使える
        $member = User::factory()->create();
        $this->list->members()->create(['user_id' => $member->id]);
        $this->paste(['items' => ['牛乳'], 'groups' => [['name' => '冷蔵', 'items' => ['卵']]]], user: $member)->assertCreated();
        $this->assertSame(2, $this->list->items()->count());
        // D-97：足した本人で数える
        $this->assertSame(2, $this->itemAdditions($member));

        $othersList = PackingList::factory()->create();
        foreach (["/api/lists/{$othersList->id}/items/paste", '/api/lists/999999/items/paste'] as $url) {
            $this->actingAsUser($this->user)
                ->postJson($url, ['items' => ['牛乳'], 'groups' => []])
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
            ->postJson("/api/lists/{$list->id}/items/paste", ['items' => ['牛乳'], 'groups' => []])
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');

        $this->app['auth']->forgetGuards();
        $this->withoutToken()
            ->postJson("/api/lists/{$this->list->id}/items/paste", ['items' => ['牛乳'], 'groups' => []])
            ->assertUnauthorized()
            ->assertJsonPath('code', 'unauthenticated');
        $this->assertSame(0, $this->list->items()->count());
    }
}
