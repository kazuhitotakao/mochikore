<?php

namespace Tests\Feature\Lists;

use App\Models\AiRequest;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\PackingListItemCheck;
use App\Models\User;
use Illuminate\Support\Facades\Event;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;

/**
 * API-100 写真から読み取って選んだ項目で、リスト・グループ・項目・メモを1回で作る（F-53、D-308、V-51）。
 */
class CreateListWithItemsTest extends ListApiTestCase
{
    private User $user;

    private AiRequest $reading;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->reading = AiRequest::factory()->for($this->user)->create();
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
     * @param  array<string, mixed>  $overrides
     * @return array<string, mixed>
     */
    private function body(array $overrides = []): array
    {
        return [
            'reading_id' => $this->reading->id,
            'title' => '遠足の持ち物',
            'category_id' => $this->categoryId('旅行・お泊まり'),
            'items' => self::names('水筒'),
            'groups' => [],
            ...$overrides,
        ];
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    private function create(array $overrides = [], ?User $user = null): TestResponse
    {
        return $this->actingAsUser($user ?? $this->user)->postJson('/api/lists/with-items', $this->body($overrides));
    }

    private function assertNothingCreated(): void
    {
        $this->assertSame(0, PackingList::withTrashed()->count());
        $this->assertSame(0, PackingListGroup::count());
        $this->assertSame(0, PackingListItem::withTrashed()->count());
        $this->assertNull($this->reading->fresh()->registered_at);
        $this->assertSame(0, $this->itemAdditions($this->user));
    }

    public function test_リスト・グループ・項目・メモを1回で作り、リスト本体を201で返す(): void
    {
        $response = $this->create([
            'title' => ' 遠足の持ち物 ',
            'description' => "雨の日は中止\r\n集合は8時",
            'items' => [
                ['name' => '水筒', 'memo' => '500ml'],
                ['name' => 'お弁当'],
                // D-29：同じ名前も別の項目として足す
                ['name' => '水筒', 'memo' => null],
            ],
            'groups' => [
                ['name' => '着るもの', 'items' => [['name' => '帽子', 'memo' => "赤\r\n名前を書く"], ['name' => '靴下', 'memo' => ' ']]],
                ['name' => '書類', 'items' => [['name' => '参加票', 'memo' => " 判子\r署名 "]]],
            ],
        ]);

        $list = PackingList::sole();
        $response->assertCreated()->assertExactJson([
            'data' => [
                'id' => $list->id,
                'title' => '遠足の持ち物',
                'description' => "雨の日は中止\n集合は8時",
                'category' => ['id' => $this->categoryId('旅行・お泊まり'), 'name' => '旅行・お泊まり'],
                // V-48・D-286：省略したら、選んでいないまま（カテゴリーの初期設定に従う）
                'is_recurring' => false,
                'is_recurring_chosen' => false,
                // D-16：最初は非公開
                'is_public' => false,
                'moderated_at' => null,
                'updated_at' => $list->updated_at->toJSON(),
            ],
        ]);
        $this->assertSame($this->user->id, $list->user_id);

        // グループと項目は送った順。項目の番号は、グループに入れない項目からの通し
        [$clothes, $papers] = $list->groups()->orderBy('sort_order')->get()->all();
        $this->assertSame([['着るもの', 0], ['書類', 1]], [[$clothes->name, $clothes->sort_order], [$papers->name, $papers->sort_order]]);
        $this->assertSame(
            [
                ['水筒', '500ml', null, 1],
                ['お弁当', null, null, 2],
                ['水筒', null, null, 3],
                // V-33：メモの途中の改行は LF にそろえて残し、空白だけならメモなしにする
                ['帽子', "赤\n名前を書く", $clothes->id, 4],
                ['靴下', null, $clothes->id, 5],
                ['参加票', "判子\n署名", $papers->id, 6],
            ],
            $list->items()->orderBy('sort_order')->get()
                ->map(fn (PackingListItem $item) => [$item->name, $item->memo, $item->group_id, $item->sort_order])->all(),
        );
        // チェックは付けず、履歴も作らない
        foreach ($list->items as $item) {
            $this->assertFalse($item->is_checked);
            $this->assertNull($item->last_checked_at);
            $this->assertNull($item->checked_by);
            // D-223：足した人は操作した本人
            $this->assertSame($this->user->id, $item->edited_by);
        }
        $this->assertSame(0, PackingListItemCheck::count());

        // D-308：読み取りの記録に、登録したリストと日時を残す
        $reading = $this->reading->fresh();
        $this->assertSame($list->id, $reading->packing_list_id);
        $this->assertTrue($reading->registered_at->isAfter(now()->subMinute()));
        // D-97：項目の件数で数える
        $this->assertSame(6, $this->itemAdditions($this->user));
    }

    public function test_くり返し使うリストの設定は、選んだときだけ保存する(): void
    {
        // V-48・D-286：省略は NULL のまま。買い物は、選んでいなければオン
        $shopping = $this->categoryId('買い物');

        $this->create(['category_id' => $shopping])->assertCreated()
            ->assertJsonPath('data.is_recurring', true)
            ->assertJsonPath('data.is_recurring_chosen', false);
        $this->create(['category_id' => $shopping, 'is_recurring' => false, 'reading_id' => AiRequest::factory()->for($this->user)->create()->id])
            ->assertCreated()
            ->assertJsonPath('data.is_recurring', false)
            ->assertJsonPath('data.is_recurring_chosen', true);

        $this->assertSame([null, false], PackingList::orderBy('id')->get()->pluck('is_recurring')->all());
    }

    public function test_項目は合わせて200件、グループは20個、メモは改行をそろえて200文字まで受け付ける(): void
    {
        $memo = str_repeat('あ', 99)."\r\n".str_repeat('😀', 100);
        $groups = array_map(fn (int $number) => [
            'name' => 'グループ'.$number,
            'items' => array_fill(0, 5, ['name' => str_repeat('水', 100), 'memo' => $memo]),
        ], range(1, 20));

        $this->create(['items' => array_fill(0, 100, ['name' => '水筒', 'memo' => $memo]), 'groups' => $groups])->assertCreated();

        $list = PackingList::sole();
        $this->assertSame(20, $list->groups()->count());
        $this->assertSame(200, $list->items()->count());
        $this->assertSame(200, $list->items()->where('memo', str_replace("\r\n", "\n", $memo))->count());
        $this->assertSame(200, $this->itemAdditions($this->user));
    }

    public function test_同じ読み取りの送り直しでは何も作らず、200で最初のリストを返す(): void
    {
        $created = $this->create(['items' => self::names('水筒', 'お弁当')])->assertCreated();

        // 送り直しの間に名前や項目が違っていても、最初に登録したリストのまま変えない
        $this->create(['title' => '別の名前', 'items' => self::names('傘')])
            ->assertOk()
            ->assertExactJson($created->json());

        $list = PackingList::sole();
        $this->assertSame(['水筒', 'お弁当'], $list->items()->orderBy('sort_order')->pluck('name')->all());
        // D-97：何も足していないので数えない
        $this->assertSame(2, $this->itemAdditions($this->user));
    }

    public function test_送り直しは、リスト100件・1時間1000件に達していても最初のリストを返す(): void
    {
        PackingList::factory()->count(99)->for($this->user)->create();
        $this->useItemAdditions($this->user, 999);
        $id = $this->create()->assertCreated()->json('data.id');
        $this->assertSame(1000, $this->itemAdditions($this->user));

        $this->create()->assertOk()->assertJsonPath('data.id', $id);

        $this->assertSame(100, $this->user->packingLists()->count());
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_登録したリストを削除した後の送り直しは404で、作り直さない(): void
    {
        $list = PackingList::findOrFail($this->create()->assertCreated()->json('data.id'));

        // D-260：削除した直後は、一時削除で残っている
        $list->delete();
        $this->create()->assertNotFound()->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);

        // 元に戻せば、また最初のリストを返す
        $list->restore();
        $this->create()->assertOk()->assertJsonPath('data.id', $list->id);

        // 整理で完全に消えると、記録のリストは空になるが、登録済みのまま残る
        $list->delete();
        $this->purgeTrash();
        $this->assertNull($this->reading->fresh()->packing_list_id);
        $this->create()->assertNotFound();

        $this->assertSame(0, PackingList::withTrashed()->count());
        $this->assertSame(1, $this->itemAdditions($this->user));
    }

    public function test_ほかの人の読み取り・存在しない番号は404で、何も作らない(): void
    {
        $others = AiRequest::factory()->create();

        foreach ([$others->id, 999999] as $readingId) {
            $this->create(['reading_id' => $readingId])
                ->assertNotFound()
                ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
        }

        $this->assertNull($others->fresh()->registered_at);
        $this->assertNothingCreated();
    }

    public function test_ほかの人が登録した読み取りの番号でも、リストを見せない(): void
    {
        $this->create()->assertCreated();

        $this->create(user: User::factory()->create())
            ->assertNotFound()
            ->assertExactJson(['message' => 'ページが見つかりません。', 'code' => 'not_found']);
    }

    public function test_100件目のリストは作れて、101件目は422_list_limit_reachedで何も作らない(): void
    {
        // D-50・C-05
        PackingList::factory()->count(99)->for($this->user)->create();
        $this->create()->assertCreated();

        $second = AiRequest::factory()->for($this->user)->create();
        $this->create(['reading_id' => $second->id, 'groups' => [['name' => '着るもの', 'items' => self::names('帽子')]]])
            ->assertUnprocessable()
            ->assertExactJson(['message' => 'リストは100件までです。', 'code' => 'list_limit_reached']);

        $this->assertSame(100, $this->user->packingLists()->count());
        $this->assertSame(1, PackingListItem::count());
        $this->assertSame(0, PackingListGroup::count());
        $this->assertNull($second->fresh()->registered_at);
        $this->assertSame(1, $this->itemAdditions($this->user));

        // リストを1つ減らせば、同じ読み取りで登録できる
        PackingList::oldest('id')->first()->delete();
        $this->create(['reading_id' => $second->id])->assertCreated();
    }

    public function test_項目の件数で数え、1時間に1000件を超えるなら429で何も作らない(): void
    {
        // D-97・C-05
        $this->useItemAdditions($this->user, 999);

        $this->create(['items' => self::names('水筒'), 'groups' => [['name' => '着るもの', 'items' => self::names('帽子')]]])
            ->assertTooManyRequests()
            ->assertJsonPath('code', 'too_many_requests')
            ->assertJsonStructure(['message', 'code', 'retry_after']);

        $this->assertSame(0, PackingList::count());
        $this->assertNull($this->reading->fresh()->registered_at);
        $this->assertSame(999, $this->itemAdditions($this->user));

        $this->create()->assertCreated();
        $this->assertSame(1000, $this->itemAdditions($this->user));
    }

    public function test_途中で失敗したら何も残さず、同じ読み取りで送り直せる(): void
    {
        // リスト・グループ・項目を入れた後の、読み取りの記録を書くところで失敗させる
        $fail = true;
        Event::listen('eloquent.updating: '.AiRequest::class, function () use (&$fail) {
            if ($fail) {
                throw new RuntimeException('テスト用の失敗');
            }
        });
        $body = ['groups' => [['name' => '着るもの', 'items' => self::names('帽子')]]];

        $this->create($body)->assertServerError()->assertJsonPath('code', 'server_error');
        $this->assertNothingCreated();

        $fail = false;
        $this->create($body)->assertCreated();
        $this->assertSame(1, PackingList::count());
        $this->assertSame(2, PackingListItem::count());
        $this->assertSame(2, $this->itemAdditions($this->user));
    }

    /**
     * 入力と、返るはずのエラーのすべて（項目 => 文）。
     *
     * @return array<string, array{array<string, mixed>, array<string, string>}>
     */
    public static function invalidInputs(): array
    {
        $invalid = '追加する項目の情報が正しくありません。もう一度読み取ってください。';
        $undefined = 'この項目は送信できません。';
        $group = fn (array $overrides = []) => [...['name' => '着るもの', 'items' => self::names('帽子')], ...$overrides];
        $inGroup = fn (mixed ...$items) => ['items' => [], 'groups' => [$group(['items' => $items])]];

        return [
            // リスト本体は API-06 と同じ条件（細かい境界は StorePackingListTest）
            'リスト名なし' => [['title' => null], ['title' => 'リスト名を入力してください。']],
            'リスト名が101文字' => [['title' => str_repeat('あ', 101)], ['title' => 'リスト名は100文字以内で入力してください。']],
            'カテゴリーなし' => [['category_id' => null], ['category_id' => 'カテゴリーを選択してください。']],
            '存在しないカテゴリー' => [['category_id' => 999999], ['category_id' => '有効なカテゴリーを選択してください。']],
            '説明文が501文字' => [['description' => str_repeat('あ', 501)], ['description' => '説明文は500文字以内で入力してください。']],
            'くり返し使うリストがnull' => [['is_recurring' => null], ['is_recurring' => 'くり返し使うリストの設定が正しくありません。もう一度操作してください。']],

            // 読み取りの番号は JSON の正の整数だけ（C-02）
            '読み取りの番号がnull' => [['reading_id' => null], ['reading_id' => $invalid]],
            '読み取りの番号が数字の文字列' => [['reading_id' => '1'], ['reading_id' => $invalid]],
            '読み取りの番号が小数' => [['reading_id' => 1.5], ['reading_id' => $invalid]],
            '読み取りの番号が0' => [['reading_id' => 0], ['reading_id' => $invalid]],
            '読み取りの番号が安全な整数の範囲外' => [['reading_id' => 9007199254740992], ['reading_id' => $invalid]],

            '項目がない' => [['items' => [], 'groups' => []], ['items' => '追加する項目がありません。']],
            '項目が合わせて201件' => [['items' => array_fill(0, 101, ['name' => '水筒']), 'groups' => [$group(['items' => array_fill(0, 100, ['name' => '帽子'])])]], ['items' => '一度に追加できるのは200件までです。']],
            'itemsがnull' => [['items' => null], ['items' => $invalid]],
            'itemsが文字列' => [['items' => '水筒'], ['items' => $invalid]],
            'itemsがオブジェクト' => [['items' => ['a' => ['name' => '水筒']]], ['items' => $invalid]],
            '項目が名前だけの文字列' => [['items' => ['水筒']], ['items.0' => $invalid, 'items.0.name' => '項目名を入力してください。']],
            '項目名なし' => [['items' => [['memo' => '500ml']]], ['items.0.name' => '項目名を入力してください。']],
            '項目名が空白だけ' => [['items' => self::names('   ')], ['items.0.name' => '項目名を入力してください。']],
            '項目名が数値' => [['items' => [['name' => 1]]], ['items.0.name' => '項目名を文字で入力してください。']],
            '項目名が101文字' => [['items' => self::names(str_repeat('あ', 101))], ['items.0.name' => '項目名は100文字以内で入力してください。']],
            '項目名に改行' => [['items' => self::names("水\n筒")], ['items.0.name' => '項目名は改行せずに入力してください。']],
            'メモが201文字' => [['items' => [['name' => '水筒', 'memo' => str_repeat('あ', 201)]]], ['items.0.memo' => 'メモは200文字以内で入力してください。']],
            'メモが数値' => [['items' => [['name' => '水筒', 'memo' => 500]]], ['items.0.memo' => 'メモを文字で入力してください。']],
            // C-03：写真のチェックの印は受け取らない
            '項目のチェック' => [['items' => [['name' => '水筒', 'is_checked' => false]]], ['items.0.is_checked' => $undefined]],

            'groupsがnull' => [['groups' => null], ['groups' => $invalid]],
            'groupsがオブジェクト' => [['groups' => ['a' => $group()]], ['groups' => $invalid]],
            'グループがオブジェクトでない' => [['groups' => ['着るもの']], ['groups.0' => $invalid, 'groups.0.name' => 'グループ名を入力してください。', 'groups.0.items' => $invalid]],
            'グループが21個' => [['groups' => array_map(fn (int $number) => $group(['name' => 'G'.$number]), range(1, 21))], ['_form' => 'グループは20個までです。']],
            'グループ名が空' => [['groups' => [$group(['name' => ''])]], ['groups.0.name' => 'グループ名を入力してください。']],
            'グループ名が101文字' => [['groups' => [$group(['name' => str_repeat('あ', 101)])]], ['groups.0.name' => 'グループ名は100文字以内で入力してください。']],
            'グループ名に改行' => [['groups' => [$group(['name' => "着る\nもの"])]], ['groups.0.name' => 'グループ名は改行せずに入力してください。']],
            'グループ名が「未分類」' => [['groups' => [$group(['name' => '未分類'])]], ['groups.0.name' => 'このグループ名は使用できません。']],
            '送る中のグループ名が同じ' => [['groups' => [$group(), $group()]], ['groups.0.name' => '同じ名前のグループがあります。', 'groups.1.name' => '同じ名前のグループがあります。']],
            'グループの中の項目の省略' => [['groups' => [['name' => '着るもの']]], ['groups.0.items' => $invalid]],
            'グループの中の項目が0件' => [['groups' => [$group(['items' => []])]], ['groups.0.items' => $invalid]],
            'グループの中の項目が文字列' => [['groups' => [$group(['items' => '帽子'])]], ['groups.0.items' => $invalid]],
            'グループの中の項目が名前だけの文字列' => [$inGroup('帽子'), ['groups.0.items.0' => $invalid, 'groups.0.items.0.name' => '項目名を入力してください。']],
            'グループの中の項目名が空' => [$inGroup(['name' => '']), ['groups.0.items.0.name' => '項目名を入力してください。']],
            'グループの中の項目名が数値' => [$inGroup(['name' => 1]), ['groups.0.items.0.name' => '項目名を文字で入力してください。']],
            'グループの中の項目名が101文字' => [$inGroup(['name' => '帽子'], ['name' => str_repeat('あ', 101)]), ['groups.0.items.1.name' => '項目名は100文字以内で入力してください。']],
            'グループの中の項目名に改行' => [$inGroup(['name' => "帽\n子"]), ['groups.0.items.0.name' => '項目名は改行せずに入力してください。']],
            'グループの中のメモが201文字' => [$inGroup(['name' => '帽子', 'memo' => str_repeat('あ', 201)]), ['groups.0.items.0.memo' => 'メモは200文字以内で入力してください。']],
            'グループの中のメモが数値' => [$inGroup(['name' => '帽子', 'memo' => 1]), ['groups.0.items.0.memo' => 'メモを文字で入力してください。']],
            'グループの中の項目のチェック' => [$inGroup(['name' => '帽子', 'is_checked' => true]), ['groups.0.items.0.is_checked' => $undefined]],
            'グループの種類' => [['groups' => [$group(['check_mode' => 'normal'])]], ['groups.0.check_mode' => $undefined]],

            // C-03・V-51：版は使わない。写真・利用者のIDなども受け取らない
            '定義していない項目' => [['base_revision' => 0], ['base_revision' => $undefined]],
            '作成者' => [['user_id' => 1], ['user_id' => $undefined]],
        ];
    }

    /**
     * @param  array<string, mixed>  $overrides
     * @param  array<string, string>  $errors
     */
    #[DataProvider('invalidInputs')]
    public function test_入力が正しくなければ422で、何も作らない(array $overrides, array $errors): void
    {
        $response = $this->create($overrides)
            ->assertUnprocessable()
            ->assertJsonPath('code', 'validation_error');

        // C-04：1項目1文。関係のない項目のエラーは混ざらない
        $this->assertSame(array_map(fn (string $message) => [$message], $errors), $response->json('errors'));
        $this->assertNothingCreated();
    }

    public function test_空の送信では、すべての必須項目のエラーを返す(): void
    {
        $invalid = '追加する項目の情報が正しくありません。もう一度読み取ってください。';

        $this->actingAsUser($this->user)->postJson('/api/lists/with-items', [])
            ->assertUnprocessable()
            ->assertExactJson([
                'message' => '入力内容を確認してください。',
                'code' => 'validation_error',
                'errors' => [
                    'title' => ['リスト名を入力してください。'],
                    'category_id' => ['カテゴリーを選択してください。'],
                    'reading_id' => [$invalid],
                    'items' => [$invalid],
                    'groups' => [$invalid],
                ],
            ]);
        $this->assertNothingCreated();
    }

    public function test_ログインしていなければ401、メール未認証なら403で、何も作らない(): void
    {
        $this->postJson('/api/lists/with-items', $this->body())
            ->assertUnauthorized()
            ->assertJsonPath('code', 'unauthenticated');

        $unverified = User::factory()->unverified()->create();
        $reading = AiRequest::factory()->for($unverified)->create();
        $this->create(['reading_id' => $reading->id], $unverified)
            ->assertForbidden()
            ->assertJsonPath('code', 'email_not_verified');

        $this->assertNull($reading->fresh()->registered_at);
        $this->assertNothingCreated();
    }
}
