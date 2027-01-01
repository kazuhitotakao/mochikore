<?php

namespace Tests\Feature\Lists;

use App\Enums\AiRequestStatus;
use App\Enums\PhotoReadingMode;
use App\Exceptions\PhotoReadingFailedException;
use App\Models\AiRequest;
use App\Models\PackingListItem;
use App\Models\User;
use App\Services\PhotoReader;
use Closure;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use SensitiveParameter;

/**
 * 写真の読み取り（API-99）の回数と費用の数え方と、1人1日の回数・全員の月の額の上限（F-53、D-309）。
 * 仮の読み取りは数えないので、数える部品に差し替えて確かめる。外部のAIは呼ばない。
 */
class PhotoReadingLimitTest extends ListApiTestCase
{
    private const URL = '/api/ai/list-photos';

    private const DAILY_MESSAGE = '今日の読み取りは上限に達しました。明日またお試しください。';

    private const MONTHLY_MESSAGE = '今月の読み取りは上限に達しました。来月またお試しください。';

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->travelTo('2027-02-10 12:00:00');
        config(['photo_reading.reader' => 'fake']);
        $this->user = $this->photoReadingUser();
        $this->actingAsUser($this->user);
    }

    public function test_答えが届いた回は、読めなかった・項目がなかった回も、回数と費用に数える(): void
    {
        foreach ([[true, [['name' => '水筒', 'memo' => null]], 'ok'], [true, [], 'no_items'], [false, [], 'unreadable']] as [$isReadable, $items, $result]) {
            AiRequest::query()->delete();
            $this->bindCountedReader(function (Closure $recordUsage) use ($isReadable, $items): array {
                // 途中で止まっても数え漏らさないよう、送る前に回数と見込みの額が入っている
                $this->assertRecorded(['status' => 'processing', 'is_counted' => true, 'estimated_cost_yen' => 0.5, 'cost_yen' => null, 'input_tokens' => null, 'output_tokens' => null]);
                $recordUsage(1800, 250, 0.1234);

                return self::answer($items, $isReadable);
            });

            $this->read()->assertOk()->assertJsonPath('data.result', $result);

            $this->assertRecorded(['status' => 'succeeded', 'is_counted' => true, 'estimated_cost_yen' => 0.5, 'cost_yen' => 0.1234, 'input_tokens' => 1800, 'output_tokens' => 250]);
        }
    }

    public function test_使用量が分からない回は、費用を空のままにする(): void
    {
        $this->bindCountedReader(fn () => self::answer());

        $this->read()->assertOk();

        $this->assertRecorded(['status' => 'succeeded', 'is_counted' => true, 'estimated_cost_yen' => 0.5, 'cost_yen' => null, 'input_tokens' => null, 'output_tokens' => null]);
    }

    public function test_読み取れなかった回は回数に数えず、かかった費用だけを残す(): void
    {
        // つながらない・時間切れ。費用が分からないので、月の額は見込みで数える
        $this->bindCountedReader(fn () => throw new PhotoReadingFailedException);
        $this->read()->assertUnprocessable()->assertJsonPath('code', 'ai_read_failed');
        $this->assertRecorded(['status' => 'failed', 'is_counted' => false, 'estimated_cost_yen' => 0.5, 'cost_yen' => null]);

        // 答えは届いたが、形が違って使えない
        AiRequest::query()->delete();
        $this->bindCountedReader(function (Closure $recordUsage): array {
            $recordUsage(1800, 20, 0.3);

            return ['is_readable' => 'yes'];
        });
        $this->read()->assertUnprocessable()->assertJsonPath('code', 'ai_read_failed');
        $this->assertRecorded(['status' => 'failed', 'is_counted' => false, 'cost_yen' => 0.3, 'input_tokens' => 1800, 'output_tokens' => 20]);

        // 想定外の不具合も、答えを渡せていない
        AiRequest::query()->delete();
        $this->bindCountedReader(function (Closure $recordUsage): array {
            $recordUsage(1800, 20, 0.3);

            throw new RuntimeException('想定外の不具合');
        });
        $this->read()->assertInternalServerError();
        $this->assertRecorded(['status' => 'failed', 'is_counted' => false, 'cost_yen' => 0.3]);
    }

    public function test_1人1日20回までにし、日本時間の0時から、また使える(): void
    {
        $this->bindCountedReader(fn () => self::answer());
        $this->travelTo('2027-02-10 23:30:00');
        // 昨日の分・数えない回・ほかの人の分は、今日の回数に入れない
        $this->record(3, ['created_at' => '2027-02-09 23:59:59']);
        $this->record(5, ['is_counted' => false, 'status' => AiRequestStatus::Failed]);
        $this->record(30, ['user_id' => User::factory()->create()->id]);
        // 0時ちょうどの分は今日。結果が分からないまま止まった回も数える
        $this->record(1, ['created_at' => '2027-02-10 00:00:00', 'status' => AiRequestStatus::Processing]);
        $this->record(18);

        $this->read()->assertOk();
        $this->assertSame(20, $this->countedToday());

        $count = AiRequest::count();
        $this->read()->assertTooManyRequests()
            ->assertHeader('Retry-After', 1800)
            ->assertExactJson(['message' => self::DAILY_MESSAGE, 'code' => 'too_many_requests', 'retry_after' => 1800]);
        // 断った回は、記録にも残さない
        $this->assertSame($count, AiRequest::count());

        $this->travelTo('2027-02-11 00:00:00');
        $this->read()->assertOk();
        $this->assertSame(1, $this->countedToday());
    }

    public function test_失敗した回は数えないので、20回目をやり直せる(): void
    {
        $this->record(19);
        $this->bindCountedReader(fn () => throw new PhotoReadingFailedException);
        $this->read()->assertUnprocessable();
        $this->read()->assertUnprocessable();

        $this->bindCountedReader(fn () => self::answer());
        $this->read()->assertOk();
        $this->read()->assertTooManyRequests();
    }

    public function test_全員の今月の費用に見込みを足して、月の額を超えるなら断る(): void
    {
        $this->bindCountedReader(fn () => self::answer());
        // 実際の費用が分かれば、見込みではなくそちらで数える。ほかの人・退会した人・回数に数えない回の費用も入れる
        $this->record(1, ['cost_yen' => 60.1, 'estimated_cost_yen' => 1]);
        $this->record(1, ['cost_yen' => 30.2, 'estimated_cost_yen' => 1, 'user_id' => User::factory()->create()->id]);
        $this->record(1, ['cost_yen' => 5.3, 'estimated_cost_yen' => 1, 'user_id' => null, 'created_at' => '2027-02-01 00:00:00']);
        $this->record(1, ['cost_yen' => 2.4, 'estimated_cost_yen' => 1, 'is_counted' => false, 'status' => AiRequestStatus::Failed]);
        // 費用が分からない回は、見込みで数える。ここまでで99.5円
        $this->record(1, ['cost_yen' => null, 'estimated_cost_yen' => 1.5, 'is_counted' => false, 'status' => AiRequestStatus::Failed]);
        // 先月の分は入れない
        $this->record(1, ['cost_yen' => 90, 'created_at' => '2027-01-31 23:59:59']);

        // ちょうど100円になるまでは読み取れる
        $this->read()->assertOk();

        $count = AiRequest::count();
        $this->read()->assertUnprocessable()
            ->assertExactJson(['message' => self::MONTHLY_MESSAGE, 'code' => 'ai_unavailable']);
        $this->assertSame($count, AiRequest::count());

        // 次の月の1日から、また使える
        $this->travelTo('2027-02-28 23:59:59');
        $this->read()->assertUnprocessable();
        $this->travelTo('2027-03-01 00:00:00');
        $this->read()->assertOk();
    }

    public function test_上限は設定で変えられ、0にすると止まる(): void
    {
        $this->bindCountedReader(fn () => self::answer());

        config(['photo_reading.daily_limit_per_user' => 2]);
        $this->read()->assertOk();
        $this->read()->assertOk();
        $this->read()->assertTooManyRequests();
        config(['photo_reading.daily_limit_per_user' => 0]);
        $this->read()->assertTooManyRequests();

        config(['photo_reading.daily_limit_per_user' => 20, 'photo_reading.monthly_limit_yen' => 1]);
        $this->read()->assertUnprocessable()->assertJsonPath('message', self::MONTHLY_MESSAGE);
        config(['photo_reading.monthly_limit_yen' => 2]);
        $this->read()->assertOk();
        config(['photo_reading.monthly_limit_yen' => 0]);
        $this->read()->assertUnprocessable()->assertJsonPath('message', self::MONTHLY_MESSAGE);
    }

    public function test_くわしく読む回は、使ったモデルとその見込みの額を記録し、同じ1回と数える(): void
    {
        $this->bindCountedReader(function (Closure $recordUsage): array {
            $recordUsage(1800, 250, 2.17);

            return self::answer();
        });
        config(['photo_reading.daily_limit_per_user' => 2]);

        $this->read(isDetailed: true)->assertOk();
        $this->assertRecorded(['model' => 'test-detailed-model', 'status' => 'succeeded', 'is_counted' => true, 'estimated_cost_yen' => 5, 'cost_yen' => 2.17]);

        $this->read()->assertOk();
        $this->assertSame(['test-detailed-model', 'test-model'], AiRequest::orderBy('id')->pluck('model')->all());
        // ふだんの読み取りと合わせて2回。どちらの読み方も止まる
        $this->read(isDetailed: true)->assertTooManyRequests()->assertJsonPath('message', self::DAILY_MESSAGE);
        $this->read()->assertTooManyRequests()->assertJsonPath('message', self::DAILY_MESSAGE);
    }

    public function test_月の残りがくわしく読む1回分に足りなければ、くわしく読む分だけを断る(): void
    {
        $this->bindCountedReader(function (Closure $recordUsage): array {
            $recordUsage(1800, 250, 0.1);

            return self::answer();
        });
        $this->record(1, ['cost_yen' => 95]);

        // ちょうど100円になるまでは、くわしく読める
        $this->read(isDetailed: true)->assertOk();

        $count = AiRequest::count();
        $this->read(isDetailed: true)->assertUnprocessable()
            ->assertExactJson(['message' => '今月の「くわしく読む」は上限に達しました。来月またお試しください。', 'code' => 'ai_unavailable']);
        $this->assertSame($count, AiRequest::count());

        $this->read()->assertOk();
    }

    public function test_仮の読み取りは、上限に達していても止めず、数えない(): void
    {
        $this->record(20, ['cost_yen' => 10]);
        config(['photo_reading.daily_limit_per_user' => 0, 'photo_reading.monthly_limit_yen' => 0]);

        $this->read()->assertOk();

        $this->assertSame(20, $this->countedToday());
        $this->assertSame('200.0000', (string) AiRequest::sum('cost_yen'));
    }

    public function test_上限に達しても、入口は消さず、ふつうの操作と読み取り済みの登録はできる(): void
    {
        $this->bindCountedReader(fn () => self::answer([['name' => '水筒', 'memo' => null]]));
        config(['photo_reading.daily_limit_per_user' => 2]);
        $first = $this->read()->assertOk()->json('data.reading_id');
        $second = $this->read()->assertOk()->json('data.reading_id');
        config(['photo_reading.monthly_limit_yen' => 0]);
        $this->read()->assertTooManyRequests();

        $this->getJson('/api/me')->assertOk()->assertJsonPath('data.can_use_ai', true);

        // 読み取り済みの結果の登録（API-100・101）
        $categoryId = $this->categoryId('旅行・お泊まり');
        $listId = $this->postJson('/api/lists/with-items', [
            'reading_id' => $first, 'title' => '旅行', 'category_id' => $categoryId, 'items' => [['name' => '水筒', 'memo' => null]], 'groups' => [],
        ])->assertCreated()->json('data.id');
        $this->postJson("/api/lists/{$listId}/items/from-photo", [
            'reading_id' => $second, 'items' => [['name' => 'タオル', 'memo' => null]], 'groups' => [],
        ])->assertSuccessful();

        // 写真を使わない操作
        $this->postJson('/api/lists', ['title' => '買い物', 'category_id' => $categoryId])->assertCreated();
        $itemId = $this->postJson("/api/lists/{$listId}/items", ['name' => '帽子'])->assertCreated()->json('data.id');
        $this->patchJson("/api/items/{$itemId}", ['is_checked' => true])->assertOk();

        $this->assertSame(['水筒', 'タオル', '帽子'], PackingListItem::where('packing_list_id', $listId)->orderBy('id')->pluck('name')->all());
    }

    private function read(bool $isDetailed = false): TestResponse
    {
        $jpeg = (string) file_get_contents(__DIR__.'/../../Fixtures/avatars/square-256.jpg');

        return $this->postJson(self::URL, ['photo' => 'data:image/jpeg;base64,'.base64_encode($jpeg), ...($isDetailed ? ['is_detailed' => true] : [])]);
    }

    /**
     * 本物のAIと同じく、回数と費用に数える読み取り。1回の見込みは0.5円で、「くわしく読む」（D-311）は別のモデルで5円。
     *
     * @param  Closure(Closure): array<string, mixed>  $answer  使用量を記録する処理を受け取り、答えを返す
     */
    private function bindCountedReader(Closure $answer): void
    {
        $this->app->instance(PhotoReader::class, new class($answer) implements PhotoReader
        {
            public function __construct(private Closure $answer) {}

            public function provider(): string
            {
                return 'test';
            }

            public function model(PhotoReadingMode $mode): string
            {
                return $mode === PhotoReadingMode::Detailed ? 'test-detailed-model' : 'test-model';
            }

            public function isCounted(): bool
            {
                return true;
            }

            public function estimatedCostYen(PhotoReadingMode $mode): float
            {
                return $mode === PhotoReadingMode::Detailed ? 5 : 0.5;
            }

            public function read(#[SensitiveParameter] string $jpeg, PhotoReadingMode $mode, Closure $recordUsage): array
            {
                return ($this->answer)($recordUsage);
            }
        });
    }

    /**
     * @param  list<array{name: string, memo: string|null}>  $items
     * @return array<string, mixed>
     */
    private static function answer(array $items = [], bool $isReadable = true): array
    {
        return ['is_readable' => $isReadable, 'has_unread' => false, 'title' => null, 'category' => null, 'items' => $items, 'groups' => []];
    }

    /**
     * 前に読み取った回の記録を足す。指定しなければ、本人が今日読み取って数えた、費用0円の回。
     *
     * @param  array<string, mixed>  $attributes
     */
    private function record(int $count, array $attributes = []): void
    {
        // 前の読み取りが終わっていないことにならないよう、1分より前にする
        AiRequest::factory()->count($count)->create([
            'user_id' => $this->user->id, 'is_counted' => true, 'cost_yen' => 0, 'created_at' => now()->subMinutes(5), ...$attributes,
        ]);
    }

    private function countedToday(): int
    {
        return $this->user->aiRequests()->where('is_counted', true)->where('created_at', '>=', now()->startOfDay())->count();
    }

    /**
     * @param  array<string, mixed>  $expected
     */
    private function assertRecorded(array $expected): void
    {
        $this->assertDatabaseCount('ai_requests', 1);
        $this->assertDatabaseHas('ai_requests', [
            'user_id' => $this->user->id, 'feature' => 'list_photo', 'provider' => 'test', 'model' => 'test-model', ...$expected,
        ]);
    }
}
