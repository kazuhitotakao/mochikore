<?php

namespace Tests\Feature\SavedGroups;

use App\Enums\GroupCheckMode;
use App\Models\SavedGroup;
use App\Models\User;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Lists\ListApiTestCase;

/**
 * API-40 よく使うグループの保存（F-28、V-21・C-05、D-102）。
 */
class StoreSavedGroupTest extends ListApiTestCase
{
    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function save(array $body): TestResponse
    {
        // V-29・D-122：チェックの動きは必須。設定を確かめないテストでは「通常」で送る
        return $this->actingAsUser($this->user)->postJson('/api/saved-groups', $body + ['check_mode' => 'normal']);
    }

    public function test_グループ名とカテゴリー1つで保存し、201で候補を返す(): void
    {
        $categoryId = $this->categoryId('買い物');

        $response = $this->save(['name' => ' 冷蔵 ', 'category_id' => $categoryId]);

        $savedGroup = SavedGroup::sole();
        $response->assertCreated()->assertExactJson([
            'data' => [
                'id' => $savedGroup->id,
                'name' => '冷蔵',
                'check_mode' => 'normal',
                'items' => [],
                'category' => ['id' => $categoryId, 'name' => '買い物'],
            ],
        ]);
        $this->assertSame($this->user->id, $savedGroup->user_id);
    }

    public function test_同じカテゴリーの同名は増やさず、200で既存の候補を返す(): void
    {
        $existing = SavedGroup::factory()->for($this->user)->create([
            'name' => '冷蔵',
            'category_id' => $this->categoryId('買い物'),
        ]);

        // 前後の空白は Laravel 標準で削ってから比べる（V-21）
        $this->save(['name' => "\u{3000}冷蔵 ", 'category_id' => $this->categoryId('買い物')])
            ->assertOk()
            ->assertJsonPath('data.id', $existing->id);

        $this->assertSame(1, SavedGroup::count());
    }

    public function test_旧画面の繰り返し利用の項目は受け取るが、覚えずに返さない(): void
    {
        // D-264：繰り返し利用の設定はやめた。形の違うものは今までどおり断る（V-21・D-243）
        $body = ['name' => '買い物', 'category_id' => $this->categoryId('買い物'), 'items' => ['牛乳', '牛乳']];

        $this->save($body + ['repeating_item_indexes' => [1]])->assertCreated()
            ->assertJsonMissingPath('data.repeating_item_indexes');

        foreach ([[2], [1, 1], ['1'], [null]] as $invalid) {
            $this->save($body + ['repeating_item_indexes' => $invalid])->assertUnprocessable();
        }
        $this->assertDatabaseMissing('saved_group_items', ['is_repeating' => true]);
        $this->actingAsUser($this->user)->getJson('/api/saved-groups')->assertOk()
            ->assertJsonMissingPath('data.0.repeating_item_indexes');
    }

    public function test_repeatを送っても、候補はnormalで覚える(): void
    {
        // D-248：check_mode は旧画面との互換用。繰り返し利用は中の項目に持つ（D-243）
        $this->save(['name' => 'いつもの買い物', 'category_id' => $this->categoryId('買い物'), 'check_mode' => 'repeat'])
            ->assertCreated()
            ->assertJsonPath('data.check_mode', 'normal');

        $this->assertSame(GroupCheckMode::Normal, SavedGroup::sole()->check_mode);
    }

    public function test_同じ名前をrepeatで保存し直しても、増やさずnormalのまま返す(): void
    {
        $existing = SavedGroup::factory()->for($this->user)->create([
            'name' => 'いつもの買い物',
            'category_id' => $this->categoryId('買い物'),
        ]);

        $this->save(['name' => 'いつもの買い物', 'category_id' => $this->categoryId('買い物'), 'check_mode' => 'repeat'])
            ->assertOk()
            ->assertJsonPath('data.id', $existing->id)
            ->assertJsonPath('data.check_mode', 'normal');

        $this->assertSame(1, SavedGroup::count());
        $this->assertSame(GroupCheckMode::Normal, $existing->fresh()->check_mode);
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function invalidCheckModes(): array
    {
        return [
            'null' => [null],
            '空欄' => [''],
            '定義外の値' => ['hidden'],
            '大文字' => ['REPEAT'],
            '数値' => [1],
            '配列' => [['repeat']],
        ];
    }

    #[DataProvider('invalidCheckModes')]
    public function test_チェックの動きが正しくなければ422で保存しない(mixed $checkMode): void
    {
        // V-29：省略・型違い・定義外の値のどれでも同じ文
        $this->save(['name' => '冷蔵', 'category_id' => $this->categoryId('買い物'), 'check_mode' => $checkMode])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath('errors.check_mode', ['グループの種類を選び直してください。']);

        $this->assertSame(0, SavedGroup::count());
    }

    public function test_チェックの動きを省略すると422で保存しない(): void
    {
        $this->actingAsUser($this->user)
            ->postJson('/api/saved-groups', ['name' => '冷蔵', 'category_id' => $this->categoryId('買い物')])
            ->assertUnprocessable()
            ->assertJsonPath('errors.check_mode', ['グループの種類を選び直してください。']);

        $this->assertSame(0, SavedGroup::count());
    }

    public function test_別のカテゴリーや別の名前なら、別の候補として保存する(): void
    {
        // D-102：照合順序が utf8mb4_bin なので「はは」と「ぱぱ」、大文字と小文字は別の名前
        $shopping = $this->categoryId('買い物');
        foreach ([
            ['冷蔵', $shopping],
            ['冷蔵', $this->categoryId('旅行・お泊まり')],
            ['はは', $shopping],
            ['ぱぱ', $shopping],
            ['Drug', $shopping],
            ['drug', $shopping],
        ] as [$name, $categoryId]) {
            $this->save(['name' => $name, 'category_id' => $categoryId])->assertCreated();
        }

        $this->assertSame(6, $this->user->savedGroups()->count());
    }

    public function test_ほかの人に同じ候補があっても、自分の候補として保存する(): void
    {
        SavedGroup::factory()->create(['name' => '冷蔵', 'category_id' => $this->categoryId('買い物')]);

        $this->save(['name' => '冷蔵', 'category_id' => $this->categoryId('買い物')])->assertCreated();

        $this->assertSame(1, $this->user->savedGroups()->count());
    }

    public function test_100件あれば新しい候補は422で、同名の既存候補は200で返す(): void
    {
        // D-102・V-21
        SavedGroup::factory()->count(99)->for($this->user)->create();
        $existing = SavedGroup::factory()->for($this->user)->create([
            'name' => '冷蔵',
            'category_id' => $this->categoryId('買い物'),
        ]);
        // ほかの人の候補と、よく使う項目（saved_items）は数えない
        SavedGroup::factory()->count(2)->create();

        $this->save(['name' => '薬局', 'category_id' => $this->categoryId('買い物')])
            ->assertUnprocessable()
            ->assertExactJson(['message' => '保存できるのは100件までです。', 'code' => 'saved_group_limit_reached']);

        $this->save(['name' => '冷蔵', 'category_id' => $this->categoryId('買い物')])
            ->assertOk()
            ->assertJsonPath('data.id', $existing->id);

        $this->assertSame(100, $this->user->savedGroups()->count());
    }

    public function test_99件なら100件目を保存できる(): void
    {
        SavedGroup::factory()->count(99)->for($this->user)->create();

        $this->save(['name' => '薬局', 'category_id' => $this->categoryId('買い物')])->assertCreated();

        $this->assertSame(100, $this->user->savedGroups()->count());
    }

    /**
     * @return array<string, array{array<string, mixed>, string, string}>
     */
    public static function invalidInputs(): array
    {
        return [
            '名前なし' => [['name' => null], 'name', '保存するグループ名を入力してください。'],
            '名前が空白だけ' => [['name' => " \u{3000}"], 'name', '保存するグループ名を入力してください。'],
            '名前が文字でない' => [['name' => 1], 'name', 'グループ名を文字で入力してください。'],
            '名前が101文字' => [['name' => str_repeat('あ', 101)], 'name', 'グループ名は100文字以内で入力してください。'],
            '名前の途中に改行' => [['name' => "冷\n蔵"], 'name', 'グループ名は改行せずに入力してください。'],
            '名前の途中にタブ' => [['name' => "冷\t蔵"], 'name', 'グループ名は改行せずに入力してください。'],
            '予約名の未分類' => [['name' => '未分類'], 'name', 'このグループ名は使用できません。'],
            'カテゴリーなし' => [['category_id' => null], 'category_id', 'カテゴリーを選択してください。'],
            'カテゴリーが数字の文字列' => [['category_id' => '1'], 'category_id', '有効なカテゴリーを選択してください。'],
            '存在しないカテゴリー' => [['category_id' => 999999], 'category_id', '有効なカテゴリーを選択してください。'],
        ];
    }

    /**
     * @param  array<string, mixed>  $override
     */
    #[DataProvider('invalidInputs')]
    public function test_入力が正しくなければ422で、保存しない(array $override, string $field, string $message): void
    {
        $this->save(['name' => '冷蔵', 'category_id' => $this->categoryId('買い物'), ...$override])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error')
            ->assertJsonPath("errors.{$field}", [$message]);

        $this->assertSame(0, SavedGroup::count());
    }

    /**
     * @return list<string>
     */
    private function itemNames(SavedGroup $savedGroup): array
    {
        return $savedGroup->items()->pluck('name')->all();
    }

    public function test_中の項目を送ると、名前を送った順に保存して返す(): void
    {
        // D-172：リストの内容（SC-07）から保存するとき。同じ名前の項目も別々に持つ
        $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり'), 'items' => [' 歯ブラシ ', 'タオル', 'タオル']])
            ->assertCreated()
            ->assertJsonPath('data.items', ['歯ブラシ', 'タオル', 'タオル']);

        $this->assertSame(['歯ブラシ', 'タオル', 'タオル'], $this->itemNames(SavedGroup::sole()));
    }

    public function test_同じ名前を保存し直すと、中の項目も新しい内容で上書きする(): void
    {
        // D-172：確認なしで上書きする。D-264：旧画面が repeat を送っても、中の項目を繰り返し利用で覚えない
        $existing = SavedGroup::factory()->for($this->user)->create(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')]);
        $existing->items()->createMany([['name' => '石けん', 'sort_order' => 0], ['name' => 'タオル', 'sort_order' => 1]]);

        $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり'), 'check_mode' => 'repeat', 'items' => ['歯ブラシ', '歯みがき粉']])
            ->assertOk()
            ->assertJsonPath('data.id', $existing->id)
            ->assertJsonPath('data.check_mode', 'normal')
            ->assertJsonPath('data.items', ['歯ブラシ', '歯みがき粉'])
            ->assertJsonMissingPath('data.repeating_item_indexes');

        $this->assertSame(1, SavedGroup::count());
        $this->assertDatabaseMissing('saved_group_items', ['is_repeating' => true]);
        $this->assertSame(['歯ブラシ', '歯みがき粉'], $this->itemNames($existing));
    }

    public function test_中の項目を0件で送ると、中の項目を空にする(): void
    {
        $existing = SavedGroup::factory()->for($this->user)->create(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')]);
        $existing->items()->create(['name' => '石けん', 'sort_order' => 0]);

        $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり'), 'items' => []])
            ->assertOk()
            ->assertJsonPath('data.items', []);

        $this->assertSame([], $this->itemNames($existing));
    }

    public function test_中の項目を送らなければ、同じ名前の候補の中の項目は変えない(): void
    {
        // D-172：グループ整理（SC-09）の保存は名前だけ
        $existing = SavedGroup::factory()->for($this->user)->create(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')]);
        $existing->items()->createMany([['name' => '石けん', 'sort_order' => 0], ['name' => 'タオル', 'sort_order' => 1]]);

        $response = $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')])
            ->assertOk()
            ->assertJsonPath('data.items', ['石けん', 'タオル']);

        $this->assertArrayNotHasKey('repeating_item_indexes', $response->json('data'));
        $this->assertSame(['石けん', 'タオル'], $this->itemNames($existing));
    }

    public function test_中の項目を送らずにrepeatを送っても、覚えている項目を変えない(): void
    {
        // D-248・D-264：旧画面のグループ整理（SC-09）からの保存。項目の名前・順番・設定は変えない
        $existing = SavedGroup::factory()->for($this->user)->create(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')]);
        $existing->items()->createMany([['name' => '石けん', 'sort_order' => 0], ['name' => 'タオル', 'sort_order' => 1]]);

        $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり'), 'check_mode' => 'repeat'])
            ->assertOk()
            ->assertJsonPath('data.check_mode', 'normal')
            ->assertJsonPath('data.items', ['石けん', 'タオル'])
            ->assertJsonMissingPath('data.repeating_item_indexes');

        $this->assertSame(['石けん', 'タオル'], $this->itemNames($existing));
        $this->assertDatabaseMissing('saved_group_items', ['is_repeating' => true]);
        $this->assertSame(GroupCheckMode::Normal, $existing->fresh()->check_mode);
    }

    public function test_中の項目は200件まで保存でき、201件なら422で保存しない(): void
    {
        $category = $this->categoryId('旅行・お泊まり');
        $this->save(['name' => '200件', 'category_id' => $category, 'items' => array_fill(0, 200, '項目')])
            ->assertCreated()
            ->assertJsonCount(200, 'data.items');

        $existing = SavedGroup::sole();
        $this->save(['name' => '200件', 'category_id' => $category, 'items' => array_fill(0, 201, '項目')])
            ->assertUnprocessable()
            ->assertJsonPath('errors.items', ['よく使うグループに保存できる項目は200件までです。']);
        $this->save(['name' => '201件', 'category_id' => $category, 'items' => array_fill(0, 201, '項目')])
            ->assertUnprocessable();

        $this->assertSame(1, SavedGroup::count());
        $this->assertCount(200, $this->itemNames($existing));
    }

    /**
     * @return array<string, array{mixed, string, string}>
     */
    public static function invalidItems(): array
    {
        $invalid = '保存する項目の情報が正しくありません。リストを読み直してください。';

        return [
            'null' => [null, 'items', $invalid],
            '配列でない' => ['歯ブラシ', 'items', $invalid],
            'キーのある配列' => [['a' => '歯ブラシ'], 'items', $invalid],
            '空の名前' => [['歯ブラシ', ''], 'items.1', '項目名を入力してください。'],
            '空白だけの名前' => [[" \u{3000}"], 'items.0', '項目名を入力してください。'],
            '名前が文字でない' => [[1], 'items.0', '項目名を文字で入力してください。'],
            '名前が101文字' => [[str_repeat('あ', 101)], 'items.0', '項目名は100文字以内で入力してください。'],
            '名前の途中に改行' => [["歯\nブラシ"], 'items.0', '項目名は改行せずに入力してください。'],
        ];
    }

    #[DataProvider('invalidItems')]
    public function test_中の項目が正しくなければ422で、何も変えない(mixed $items, string $field, string $message): void
    {
        $existing = SavedGroup::factory()->for($this->user)->create(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり')]);
        $existing->items()->create(['name' => '石けん', 'sort_order' => 0]);

        $response = $this->save(['name' => '洗面用具', 'category_id' => $this->categoryId('旅行・お泊まり'), 'check_mode' => 'repeat', 'items' => $items])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        // 項目パス（items.0 など）は点を含むので、assertJsonPath ではなくキーで読む
        $this->assertSame([$message], $response->json('errors')[$field] ?? null);

        $this->assertSame(GroupCheckMode::Normal, $existing->fresh()->check_mode);
        $this->assertSame(['石けん'], $this->itemNames($existing));
    }

    public function test_100文字はコードポイントで数えて受け付ける(): void
    {
        $this->save(['name' => str_repeat('😀', 100), 'category_id' => $this->categoryId('その他')])->assertCreated();
    }

    public function test_メール未認証なら403、ログインしていなければ401(): void
    {
        $unverified = User::factory()->unverified()->create();
        $body = ['name' => '冷蔵', 'category_id' => $this->categoryId('買い物'), 'check_mode' => 'normal'];

        $this->actingAsUser($unverified)->postJson('/api/saved-groups', $body)
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');

        $this->app['auth']->forgetGuards();
        $this->withoutToken()->postJson('/api/saved-groups', $body)
            ->assertUnauthorized()
            ->assertJsonPath('code', 'unauthenticated');
        $this->assertSame(0, SavedGroup::count());
    }
}
