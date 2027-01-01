<?php

namespace Tests\Feature\Lists;

use App\Enums\AiRequestStatus;
use App\Enums\PhotoReadingMode;
use App\Models\AiRequest;
use App\Models\PackingList;
use App\Models\User;
use App\Services\FakePhotoReader;
use App\Services\PhotoReader;
use Closure;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Sleep;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use SensitiveParameter;

/**
 * API-99 写真に書いてある項目を読み取る（F-53、SC-22、D-305〜D-311、V-50）。
 */
class ReadListPhotoTest extends ListApiTestCase
{
    private const URL = '/api/ai/list-photos';

    private const FAILED = '読み取れませんでした。もう一度お試しください。';

    protected function setUp(): void
    {
        parent::setUp();

        config(['photo_reading.reader' => 'fake']);
    }

    public function test_ふつうに読めたときの候補を返し、リストは変えない(): void
    {
        $user = $this->photoReadingUser();

        $this->actingAsUser($user)->postJson(self::URL, ['photo' => self::photo()])
            ->assertOk()
            ->assertExactJson(['data' => [
                'reading_id' => AiRequest::sole()->id,
                'result' => 'ok',
                'has_unread' => false,
                'truncated' => false,
                'title' => '遠足の持ち物',
                'category_id' => $this->categoryId('保育園・学校'),
                'items' => [
                    ['name' => 'ビニール袋', 'memo' => '2枚'],
                    ['name' => 'レジャーシート', 'memo' => null],
                ],
                'groups' => [
                    ['name' => '食事', 'items' => [['name' => 'お弁当', 'memo' => null], ['name' => '水筒', 'memo' => null]]],
                    ['name' => '衣類', 'items' => [['name' => '着替え', 'memo' => '2組'], ['name' => 'カッパ', 'memo' => '雨天時のみ']]],
                ],
            ]]);

        $this->assertSame(0, PackingList::count());
        $this->assertRecorded($user, AiRequestStatus::Succeeded);
    }

    /**
     * @param  array<string, mixed>  $expected
     */
    #[DataProvider('scenes')]
    public function test_読み取った結果の場面ごとに、理由と印を分けて返す(string $scene, array $expected): void
    {
        $user = $this->photoReadingUser();
        config(['photo_reading.fake_scene' => $scene]);

        $data = $this->actingAsUser($user)->postJson(self::URL, ['photo' => self::photo()])->assertOk()->json('data');

        foreach ($expected as $key => $value) {
            $this->assertSame($value, $data[$key], $key);
        }
        $this->assertRecorded($user, AiRequestStatus::Succeeded);
    }

    /**
     * @return array<string, array{string, array<string, mixed>}>
     */
    public static function scenes(): array
    {
        return [
            '読めない所があった' => ['partial', ['result' => 'ok', 'has_unread' => true, 'truncated' => false]],
            '項目がない' => ['no_items', ['result' => 'no_items', 'has_unread' => false, 'title' => null, 'category_id' => null, 'items' => [], 'groups' => []]],
            '文字を読めない' => ['unreadable', ['result' => 'unreadable', 'has_unread' => true, 'items' => [], 'groups' => []]],
            // D-307：同じ項目があってもまとめない
            '同じ項目がある' => ['duplicates', ['result' => 'ok', 'items' => [
                ['name' => '食パン', 'memo' => '6枚'],
                ['name' => '牛乳', 'memo' => null],
                ['name' => 'しょうゆ', 'memo' => '減塩'],
                ['name' => 'しょうゆ', 'memo' => null],
                ['name' => 'のり', 'memo' => null],
                ['name' => 'のり', 'memo' => null],
            ]]],
        ];
    }

    public function test_くわしく読むと、読み取れなかった写真も読み直せる(): void
    {
        $this->actingAsUser($this->photoReadingUser());
        $names = fn (array $data) => array_map(fn (array $group) => array_column($group['items'], 'name'), $data['groups']);

        foreach (['', 'partial', 'unreadable'] as $scene) {
            config(['photo_reading.fake_scene' => $scene]);
            $first = $this->postJson(self::URL, ['photo' => self::photo(), 'is_detailed' => false])->assertOk()->json('data');
            $detailed = $this->postJson(self::URL, ['photo' => self::photo(), 'is_detailed' => true])->assertOk()->json('data');

            // 読み直した結果は、別の番号で登録する（D-308）
            $this->assertNotSame($first['reading_id'], $detailed['reading_id']);
            $this->assertNotContains('帽子', array_merge([], ...$names($first)));
            $this->assertSame('ok', $detailed['result']);
            $this->assertFalse($detailed['has_unread']);
            $this->assertSame([['お弁当', '水筒'], ['着替え', 'カッパ', '帽子']], $names($detailed));
        }

        config(['photo_reading.fake_scene' => 'no_items']);
        $this->postJson(self::URL, ['photo' => self::photo(), 'is_detailed' => true])->assertOk()->assertJsonPath('data.result', 'no_items');

        config(['photo_reading.fake_scene' => 'monthly_limit']);
        $this->postJson(self::URL, ['photo' => self::photo(), 'is_detailed' => true])->assertUnprocessable()
            ->assertExactJson(['message' => '今月の「くわしく読む」は上限に達しました。来月またお試しください。', 'code' => 'ai_unavailable']);
    }

    public function test_読み取る部品には読み方を渡し、省略はふだんの読み取りにする(): void
    {
        $modes = [];
        $this->bindReader(function (string $photo, PhotoReadingMode $mode) use (&$modes) {
            $modes[] = $mode;

            return ['is_readable' => true, 'has_unread' => false, 'title' => null, 'category' => null, 'items' => [], 'groups' => []];
        });
        $this->actingAsUser($this->photoReadingUser());

        foreach ([[], ['is_detailed' => false], ['is_detailed' => true]] as $body) {
            $this->postJson(self::URL, ['photo' => self::photo(), ...$body])->assertOk();
        }

        $this->assertSame([PhotoReadingMode::Normal, PhotoReadingMode::Normal, PhotoReadingMode::Detailed], $modes);
    }

    public function test_多すぎるときは、画面に並ぶ順で20グループ・200件までにして、一部だけと知らせる(): void
    {
        config(['photo_reading.fake_scene' => 'many']);

        $data = $this->actingAsUser($this->photoReadingUser())->postJson(self::URL, ['photo' => self::photo()])->assertOk()->json('data');

        $this->assertTrue($data['truncated']);
        $this->assertSame([], $data['items']);
        $this->assertCount(20, $data['groups']);
        $this->assertSame('棚20', $data['groups'][19]['name']);
        $this->assertSame(200, array_sum(array_map(fn (array $group) => count($group['items']), $data['groups'])));
    }

    public function test_遅い場面は、ほかの通信の待ち時間より長く待ってから返す(): void
    {
        Sleep::fake();
        config(['photo_reading.fake_scene' => 'slow']);

        $this->actingAsUser($this->photoReadingUser())->postJson(self::URL, ['photo' => self::photo()])
            ->assertOk()->assertJsonPath('data.result', 'ok');

        Sleep::assertSequence([Sleep::for(20)->seconds()]);
    }

    public function test_読み取る側の失敗は、通信の失敗と区別できる422で返す(): void
    {
        $user = $this->photoReadingUser();
        config(['photo_reading.fake_scene' => 'error']);

        $this->actingAsUser($user)->postJson(self::URL, ['photo' => self::photo()])
            ->assertUnprocessable()
            ->assertExactJson(['message' => self::FAILED, 'code' => 'ai_read_failed']);
        $this->assertRecorded($user, AiRequestStatus::Failed);

        // 終わった読み取りなので、すぐにやり直せる
        config(['photo_reading.fake_scene' => 'ok']);
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk();
    }

    public function test_上限の場面は、読み取らずに断る(): void
    {
        $this->travelTo('2027-01-31 23:00:00');
        $this->actingAsUser($this->photoReadingUser());

        config(['photo_reading.fake_scene' => 'daily_limit']);
        $this->postJson(self::URL, ['photo' => self::photo()])
            ->assertTooManyRequests()
            // 日の区切りは日本時間の0時
            ->assertHeader('Retry-After', 3600)
            ->assertExactJson([
                'message' => '今日の読み取りは上限に達しました。明日またお試しください。',
                'code' => 'too_many_requests',
                'retry_after' => 3600,
            ]);

        config(['photo_reading.fake_scene' => 'monthly_limit']);
        $this->postJson(self::URL, ['photo' => self::photo()])
            ->assertUnprocessable()
            ->assertExactJson([
                'message' => '今月の読み取りは上限に達しました。来月またお試しください。',
                'code' => 'ai_unavailable',
            ]);

        // D-309：断った回は、記録にも回数にも残さない
        $this->assertDatabaseEmpty('ai_requests');
    }

    public function test_使えないときは、写真を読み取らずに断る(): void
    {
        $this->actingAsUser($this->photoReadingUser());
        $assertUnavailable = fn () => $this->postJson(self::URL, ['photo' => self::photo()])
            ->assertUnprocessable()
            ->assertExactJson(['message' => '写真の読み取りは今使えません。', 'code' => 'ai_unavailable']);

        foreach ([null, '', 'unknown'] as $reader) {
            config(['photo_reading.reader' => $reader]);
            $assertUnavailable();
        }

        // D-305：本番では、設定を間違えても見本を返さない
        config(['photo_reading.reader' => 'fake']);
        foreach (['production', 'staging'] as $environment) {
            $this->app->detectEnvironment(fn () => $environment);
            $assertUnavailable();
        }

        // D-309：設定していても、許可していない人には読み取らせない
        $this->app->detectEnvironment(fn () => 'testing');
        $this->allowPhotoReading(User::factory()->create());
        $assertUnavailable();
        $this->allowPhotoReading();
        $assertUnavailable();

        $this->assertDatabaseEmpty('ai_requests');
    }

    public function test_前の読み取りが終わるまで次を受け付けず、1分を過ぎたら終わったものとみなす(): void
    {
        $this->freezeSecond();
        $user = $this->photoReadingUser();
        $running = AiRequest::factory()->for($user)->create(['status' => AiRequestStatus::Processing, 'created_at' => now()->subSeconds(20)]);
        // ほかの人の読み取り中は関係しない
        AiRequest::factory()->create(['status' => AiRequestStatus::Processing]);
        $this->actingAsUser($user);

        $this->postJson(self::URL, ['photo' => self::photo()])
            ->assertTooManyRequests()
            ->assertExactJson([
                'message' => '前の読み取りが終わっていません。少し待ってからお試しください。',
                'code' => 'too_many_requests',
                'retry_after' => 40,
            ]);
        $this->assertSame(1, $user->aiRequests()->count());

        $this->travel(39)->seconds();
        $this->postJson(self::URL, ['photo' => self::photo()])->assertTooManyRequests()->assertJsonPath('retry_after', 1);

        $this->travel(1)->seconds();
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk();
        // 止まったままの前の行は、結果が分からないので変えない
        $this->assertSame(AiRequestStatus::Processing, $running->fresh()->status);
    }

    public function test_返した番号で、読み取った項目を1回だけ登録できる(): void
    {
        $user = $this->photoReadingUser();
        $reading = $this->actingAsUser($user)->postJson(self::URL, ['photo' => self::photo()])->assertOk()->json('data');

        $body = [
            'reading_id' => $reading['reading_id'],
            'title' => $reading['title'],
            'category_id' => $reading['category_id'],
            'items' => $reading['items'],
            'groups' => $reading['groups'],
        ];
        $listId = $this->postJson('/api/lists/with-items', $body)->assertCreated()->json('data.id');
        $this->postJson('/api/lists/with-items', $body)->assertOk()->assertJsonPath('data.id', $listId);

        $this->assertSame(['ビニール袋', 'レジャーシート', 'お弁当', '水筒', '着替え', 'カッパ'], PackingList::sole()->items()->orderBy('id')->pluck('name')->all());
    }

    public function test_登録の条件に合わない答えは、合わせてから返す(): void
    {
        $long = str_repeat('あ', 100);
        $this->bindReader(fn () => [
            'is_readable' => true,
            'has_unread' => false,
            'title' => "　夏の\n旅行{$long}",
            'category' => ' 旅行・お泊まり ',
            'items' => [
                ['name' => "\t日焼け\r\n止め ", 'memo' => " 1本\r\n子ども用 "],
                ['name' => '　', 'memo' => '名前がない'],
                ['name' => "{$long}い", 'memo' => str_repeat('😀', 201)],
                ['name' => str_repeat('う', 99).' え', 'memo' => '  '],
                ['name' => '0', 'memo' => '0'],
                // 決めていない項目は捨てる。メモの省略は、メモなしと同じ
                ['name' => 'タオル', 'is_checked' => true],
            ],
            'groups' => [
                ['name' => '洗面 ', 'items' => [['name' => '歯ブラシ', 'memo' => null]]],
                ['name' => '空のグループ', 'items' => []],
                ['name' => '名前のない項目だけ', 'items' => [['name' => '', 'memo' => null]]],
                ['name' => '未分類', 'items' => [['name' => '充電器', 'memo' => null]]],
                ['name' => '123', 'items' => [['name' => '数字の名前', 'memo' => null]]],
                ['name' => '洗面', 'items' => [['name' => 'くし', 'memo' => null]]],
                ['name' => '', 'items' => [['name' => '傘', 'memo' => null]]],
            ],
            'note' => '決めていない項目',
        ]);

        $data = $this->actingAsUser($this->photoReadingUser())->postJson(self::URL, ['photo' => self::photo()])->assertOk()->json('data');

        $this->assertSame('夏の 旅行'.str_repeat('あ', 95), $data['title']);
        $this->assertSame($this->categoryId('旅行・お泊まり'), $data['category_id']);
        $this->assertSame([
            ['name' => '日焼け 止め', 'memo' => "1本\n子ども用"],
            ['name' => $long, 'memo' => str_repeat('😀', 200)],
            // 切った所に残った空白も除く
            ['name' => str_repeat('う', 99), 'memo' => null],
            ['name' => '0', 'memo' => '0'],
            ['name' => 'タオル', 'memo' => null],
            ['name' => '充電器', 'memo' => null],
            ['name' => '傘', 'memo' => null],
        ], $data['items']);
        $this->assertSame([
            ['name' => '洗面', 'items' => [['name' => '歯ブラシ', 'memo' => null], ['name' => 'くし', 'memo' => null]]],
            ['name' => '123', 'items' => [['name' => '数字の名前', 'memo' => null]]],
        ], $data['groups']);
        $this->assertFalse($data['truncated']);
        $this->assertArrayNotHasKey('note', $data);

        // 整えた答えは、そのまま登録の条件（V-51）に合う
        $this->postJson('/api/lists/with-items', [
            'reading_id' => $data['reading_id'],
            'title' => $data['title'],
            'category_id' => $data['category_id'],
            'items' => $data['items'],
            'groups' => $data['groups'],
        ])->assertCreated();
    }

    public function test_200件と20グループは、ちょうどまで返す(): void
    {
        $items = fn (int $count) => array_map(fn (int $number) => ['name' => "項目{$number}", 'memo' => null], range(1, $count));
        $answer = fn (array $items, array $groups) => ['is_readable' => true, 'has_unread' => false, 'title' => null, 'category' => '知らないカテゴリー', 'items' => $items, 'groups' => $groups];
        $groups = fn (int $count, int $each) => array_map(fn (int $number) => ['name' => "グループ{$number}", 'items' => $items($each)], range(1, $count));
        $this->actingAsUser($this->photoReadingUser());

        $this->bindReader(fn () => $answer($items(100), $groups(20, 5)));
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk()
            ->assertJsonPath('data.truncated', false)
            ->assertJsonPath('data.title', null)
            ->assertJsonPath('data.category_id', null)
            ->assertJsonCount(100, 'data.items')
            ->assertJsonCount(20, 'data.groups');

        // 画面でいちばん下に並ぶ、グループに入れない項目から切る
        $this->bindReader(fn () => $answer($items(101), $groups(20, 5)));
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk()
            ->assertJsonPath('data.truncated', true)
            ->assertJsonCount(100, 'data.items')
            ->assertJsonCount(20, 'data.groups');

        // 200件に収まっていても、21個目のグループは返せない
        $this->bindReader(fn () => $answer([], $groups(21, 1)));
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk()
            ->assertJsonPath('data.truncated', true)
            ->assertJsonCount(20, 'data.groups');

        // 切った結果、中の項目がなくなったグループは出さない
        $this->bindReader(fn () => $answer([], [['name' => '大きいグループ', 'items' => $items(200)], ['name' => '入らないグループ', 'items' => $items(1)]]));
        $this->postJson(self::URL, ['photo' => self::photo()])->assertOk()
            ->assertJsonPath('data.truncated', true)
            ->assertJsonCount(1, 'data.groups')
            ->assertJsonCount(200, 'data.groups.0.items');
    }

    /**
     * @param  array<string, mixed>  $changes
     */
    #[DataProvider('wrongShapes')]
    public function test_形の違う答えは、読み取れなかったものとして扱う(array $changes): void
    {
        $user = $this->photoReadingUser();
        $this->bindReader(fn () => [
            'is_readable' => true, 'has_unread' => false, 'title' => null, 'category' => null, 'items' => [], 'groups' => [], ...$changes,
        ]);

        $this->actingAsUser($user)->postJson(self::URL, ['photo' => self::photo()])
            ->assertUnprocessable()
            ->assertExactJson(['message' => self::FAILED, 'code' => 'ai_read_failed']);
        $this->assertRecorded($user, AiRequestStatus::Failed);
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function wrongShapes(): array
    {
        return [
            '読めたかが文字' => [['is_readable' => 'yes']],
            '読めたかがない' => [['is_readable' => null]],
            '読めない所があったかがない' => [['has_unread' => null]],
            'リスト名が配列' => [['title' => ['遠足']]],
            'カテゴリーが番号' => [['category' => 4]],
            '項目がない' => [['items' => null]],
            '項目が文字だけ' => [['items' => ['水筒']]],
            '項目に名前がない' => [['items' => [['memo' => '1本']]]],
            'メモが数' => [['items' => [['name' => '水筒', 'memo' => 1]]]],
            '項目に番号以外の鍵' => [['items' => ['a' => ['name' => '水筒', 'memo' => null]]]],
            'グループが文字だけ' => [['groups' => ['食事']]],
            'グループの名前が数' => [['groups' => [['name' => 1, 'items' => []]]]],
            'グループの項目がない' => [['groups' => [['name' => '食事']]]],
            'グループの中の名前が数' => [['groups' => [['name' => '食事', 'items' => [['name' => 1, 'memo' => null]]]]]],
        ];
    }

    public function test_写真と読み取った文字を、表にもログにも残さない(): void
    {
        $logged = [];
        Event::listen(function (MessageLogged $event) use (&$logged) {
            $logged[] = $event->message.' '.($event->context['exception'] ?? '');
        });
        $user = $this->photoReadingUser();
        $this->actingAsUser($user);
        $photo = self::photo();

        // 想定外の不具合は500で返し、原因を直せるようログに残す。そこにも写真は出さない
        $this->bindReader(fn (#[SensitiveParameter] string $jpeg) => throw new RuntimeException('想定外の不具合'));
        $this->postJson(self::URL, ['photo' => $photo])->assertInternalServerError()->assertJsonPath('code', 'server_error');
        $this->assertCount(1, $logged);
        $this->assertStringContainsString('想定外の不具合', $logged[0]);
        $this->assertStringNotContainsString('JFIF', $logged[0]);
        $this->assertStringNotContainsString(substr(base64_decode(explode(',', $photo)[1]), 0, 10), $logged[0]);
        $this->assertStringNotContainsString(substr(explode(',', $photo)[1], 0, 10), $logged[0]);
        $this->assertRecorded($user, AiRequestStatus::Failed);

        // 読み取れた・読み取れなかった・答えの形が違うは、どれもログに残さない
        $this->bindReader(fn () => ['is_readable' => '秘密の答え']);
        $this->postJson(self::URL, ['photo' => $photo])->assertUnprocessable();
        $this->bindReader(fn () => [
            'is_readable' => true, 'has_unread' => false, 'title' => '秘密のリスト', 'category' => null,
            'items' => [['name' => '秘密の項目', 'memo' => '秘密のメモ']], 'groups' => [],
        ]);
        $this->postJson(self::URL, ['photo' => $photo])->assertOk();
        $this->assertCount(1, $logged);

        $saved = json_encode(AiRequest::all()->toArray(), JSON_UNESCAPED_UNICODE);
        $this->assertStringNotContainsString('秘密', $saved);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    #[DataProvider('invalidBodies')]
    public function test_写真が条件に合わなければ、読み取らずに422を返す(array $body, string $field, string $message): void
    {
        $this->actingAsUser($this->photoReadingUser())->postJson(self::URL, $body)
            ->assertUnprocessable()
            ->assertExactJson([
                'message' => '入力内容を確認してください。',
                'code' => 'validation_error',
                'errors' => [$field => [$message]],
            ]);

        // D-309：入力エラーで断った回は、回数に数えない
        $this->assertDatabaseEmpty('ai_requests');
    }

    /**
     * @return array<string, array{array<string, mixed>, string, string}>
     */
    public static function invalidBodies(): array
    {
        $required = '写真を選んでください。';
        $invalid = 'この写真は使えません。別の写真を選んでください。';
        $mode = '読み取り方が正しくありません。もう一度お試しください。';
        $jpeg = self::fixture('square-256.jpg');
        $dataUrl = fn (string $bytes, string $type = 'image/jpeg') => "data:{$type};base64,".base64_encode($bytes);

        return [
            '省略' => [[], 'photo', $required],
            '空文字' => [['photo' => ''], 'photo', $required],
            '空白だけ' => [['photo' => ' '], 'photo', $required],
            'null' => [['photo' => null], 'photo', $required],
            '数値' => [['photo' => 123], 'photo', $invalid],
            '配列' => [['photo' => [$dataUrl($jpeg)]], 'photo', $invalid],
            '中身だけ' => [['photo' => base64_encode($jpeg)], 'photo', $invalid],
            'PNGのdata URL' => [['photo' => $dataUrl(self::fixture('square-256.png'), 'image/png')], 'photo', $invalid],
            // 種類を JPEG と書いても、中身で確かめる
            'JPEGと書いたPNG' => [['photo' => $dataUrl(self::fixture('square-256.png'))], 'photo', $invalid],
            'JPEGと書いた文字' => [['photo' => $dataUrl('持ち物：水筒')], 'photo', $invalid],
            'base64でない' => [['photo' => 'data:image/jpeg;base64,***'], 'photo', $invalid],
            '中身が空' => [['photo' => 'data:image/jpeg;base64,'], 'photo', $invalid],
            '壊れたJPEG' => [['photo' => $dataUrl(substr($jpeg, 0, 40))], 'photo', $invalid],
            '横が2,001px' => [['photo' => $dataUrl(self::resized($jpeg, 2001, 100))], 'photo', $invalid],
            '縦が2,001px' => [['photo' => $dataUrl(self::resized($jpeg, 100, 2001))], 'photo', $invalid],
            '2.5MBを1バイト超える' => [['photo' => $dataUrl(self::padded($jpeg, AiRequest::MAX_PHOTO_BYTES + 1))], 'photo', $invalid],
            '読み方がnull' => [['photo' => $dataUrl($jpeg), 'is_detailed' => null], 'is_detailed', $mode],
            '読み方が数値' => [['photo' => $dataUrl($jpeg), 'is_detailed' => 1], 'is_detailed', $mode],
            '読み方が文字' => [['photo' => $dataUrl($jpeg), 'is_detailed' => 'true'], 'is_detailed', $mode],
            '読み方が配列' => [['photo' => $dataUrl($jpeg), 'is_detailed' => [true]], 'is_detailed', $mode],
            '定義していないキー' => [['photo' => $dataUrl($jpeg), 'list_id' => 1], 'list_id', 'この項目は送信できません。'],
        ];
    }

    public function test_長い辺と容量が、ちょうど上限の写真は受け取る(): void
    {
        $jpeg = self::fixture('square-256.jpg');
        $received = [];
        $this->bindReader(function (string $photo) use (&$received) {
            $received[] = $photo;

            return ['is_readable' => true, 'has_unread' => false, 'title' => null, 'category' => null, 'items' => [], 'groups' => []];
        });
        $this->actingAsUser($this->photoReadingUser());

        $photos = [
            self::resized($jpeg, AiRequest::MAX_PHOTO_SIDE, 1),
            self::resized($jpeg, 1, AiRequest::MAX_PHOTO_SIDE),
            self::padded($jpeg, AiRequest::MAX_PHOTO_BYTES),
        ];
        foreach ($photos as $photo) {
            $this->postJson(self::URL, ['photo' => 'data:image/jpeg;base64,'.base64_encode($photo)])->assertOk();
        }

        // 読み取る部品には、作り直さずにそのまま渡す
        $this->assertSame($photos, $received);
    }

    public function test_未ログインは401、メール未認証は403にし、どちらも読み取らない(): void
    {
        $this->postJson(self::URL, ['photo' => self::photo()])->assertUnauthorized()->assertJsonPath('code', 'unauthenticated');

        $unverified = User::factory()->unverified()->create();
        $this->allowPhotoReading($unverified);
        $this->actingAsUser($unverified)->postJson(self::URL, ['photo' => self::photo()])
            ->assertForbidden()->assertJsonPath('code', 'email_not_verified');

        $this->assertDatabaseEmpty('ai_requests');
    }

    /**
     * D-309：仮の読み取りは、結果にかかわらず回数にも費用にも数えない。
     */
    private function assertRecorded(User $user, AiRequestStatus $status): void
    {
        $this->assertDatabaseCount('ai_requests', 1);
        $this->assertDatabaseHas('ai_requests', [
            'user_id' => $user->id,
            'feature' => 'list_photo',
            'status' => $status->value,
            'provider' => 'fake',
            'model' => null,
            'input_tokens' => null,
            'output_tokens' => null,
            'is_counted' => false,
            'estimated_cost_yen' => 0,
            'cost_yen' => 0,
            'packing_list_id' => null,
            'registered_at' => null,
        ]);
    }

    /**
     * 決めた答えを返す読み取りに差し替える。外部のAIは呼ばない。
     */
    private function bindReader(Closure $answer): void
    {
        $this->app->instance(PhotoReader::class, new class($answer) extends FakePhotoReader
        {
            public function __construct(private Closure $answer) {}

            public function read(#[SensitiveParameter] string $jpeg, PhotoReadingMode $mode, Closure $recordUsage): array
            {
                return ($this->answer)($jpeg, $mode);
            }
        });
    }

    private static function photo(): string
    {
        return 'data:image/jpeg;base64,'.base64_encode(self::fixture('square-256.jpg'));
    }

    private static function fixture(string $name): string
    {
        return (string) file_get_contents(__DIR__.'/../../Fixtures/avatars/'.$name);
    }

    /**
     * JPEG の見出し（SOF）に書いてある大きさだけを書き換える。大きい写真を用意せずに、辺の長さの境目を確かめるため。
     */
    private static function resized(string $jpeg, int $width, int $height): string
    {
        $offset = 2;
        while (! in_array(ord($jpeg[$offset + 1]), [0xC0, 0xC1, 0xC2], true)) {
            $offset += 2 + unpack('n', $jpeg, $offset + 2)[1];
        }

        return substr_replace($jpeg, pack('nn', $height, $width), $offset + 5, 4);
    }

    private static function padded(string $jpeg, int $bytes): string
    {
        return $jpeg.str_repeat("\0", $bytes - strlen($jpeg));
    }
}
