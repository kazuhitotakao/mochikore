<?php

namespace Tests\Feature\Lists;

use App\Models\AiRequest;
use App\Models\Category;
use App\Models\PackingList;
use App\Models\User;
use App\Services\AnthropicPhotoReader;
use App\Services\PhotoReader;
use App\Services\PhotoReadingAgent;
use Illuminate\Http\Client\Request;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Claude で写真を読み取る部品（AnthropicPhotoReader、D-310・D-311）。API-99 から呼び、送る中身・費用の記録・失敗の扱いを確かめる。
 * 外部のAIへは送らず、決めた答えを返す（TestCase が、本当の送信を止めている）。
 */
class AnthropicPhotoReaderTest extends ListApiTestCase
{
    private const FAILED = '読み取れませんでした。もう一度お試しください。';

    private const KEY = 'test-anthropic-key';

    private User $user;

    /**
     * @var list<MessageLogged>
     */
    private array $logged = [];

    protected function setUp(): void
    {
        parent::setUp();

        config(['photo_reading.reader' => 'anthropic', 'ai.providers.anthropic.key' => self::KEY]);
        $this->user = $this->photoReadingUser();
        $this->actingAsUser($this->user);
        Event::listen(function (MessageLogged $event): void {
            $this->logged[] = $event;
        });
    }

    public function test_読み取った項目を返し、使ったモデルと費用を記録する(): void
    {
        $this->fakeAnswer([
            'title' => '遠足の持ち物',
            'category' => '保育園・学校',
            'items' => [['name' => 'ビニール袋', 'memo' => '2枚']],
            'groups' => [['name' => '食事', 'items' => [['name' => '水筒', 'memo' => null]]]],
        ]);

        $this->read()
            ->assertOk()
            ->assertExactJson(['data' => [
                'reading_id' => AiRequest::sole()->id,
                'result' => 'ok',
                'has_unread' => false,
                'truncated' => false,
                'title' => '遠足の持ち物',
                'category_id' => $this->categoryId('保育園・学校'),
                'items' => [['name' => 'ビニール袋', 'memo' => '2枚']],
                'groups' => [['name' => '食事', 'items' => [['name' => '水筒', 'memo' => null]]]],
            ]]);

        // (3,000 × 0.1ドル ＋ 500 × 0.5ドル) ÷ 100万 × 165円
        $this->assertRecorded([
            'status' => 'succeeded', 'model' => 'claude-haiku-5-5', 'input_tokens' => 3000, 'output_tokens' => 500, 'is_counted' => true, 'cost_yen' => 0.0908,
        ]);
        $this->assertSame([], $this->logged);
    }

    public function test_くわしく読む回は、よく読めるモデルで読み、その単価で費用を記録する(): void
    {
        $this->fakeAnswer();

        $this->read(isDetailed: true)->assertOk();

        Http::assertSent(fn (Request $request) => $request['model'] === 'claude-sonnet-5-6');
        // (3,000 × 2ドル ＋ 500 × 10ドル) ÷ 100万 × 165円
        $this->assertRecorded(['status' => 'succeeded', 'model' => 'claude-sonnet-5-6', 'cost_yen' => 1.815]);
    }

    public function test_モデル・単価・為替は、設定で変えられる(): void
    {
        config([
            'photo_reading.models.normal' => ['name' => 'claude-next', 'input_usd' => 1.0, 'output_usd' => 4.0],
            'photo_reading.yen_per_usd' => 200.0,
        ]);
        $this->fakeAnswer();

        $this->read()->assertOk();

        Http::assertSent(fn (Request $request) => $request['model'] === 'claude-next');
        $this->assertRecorded(['model' => 'claude-next', 'cost_yen' => 1]);
    }

    public function test_送るのは、写真1枚と読み取りの指示だけ(): void
    {
        $this->user->update(['display_name' => '送らない表示名']);
        PackingList::factory()->for($this->user)->create(['title' => '送らないリスト名']);
        $this->fakeAnswer();

        $this->read()->assertOk();

        Http::assertSentCount(1);
        Http::assertSent(function (Request $request): bool {
            $this->assertSame('POST', $request->method());
            $this->assertSame('https://api.anthropic.com/v1/messages', $request->url());
            $this->assertTrue($request->hasHeader('x-api-key', self::KEY));
            $this->assertTrue($request->hasHeader('anthropic-version', '2026-10-21'));
            // 使わない機能の印・もちこれや利用者の分かる情報を、ヘッダーに付けない
            $this->assertEqualsCanonicalizing(
                ['content-length', 'user-agent', 'content-type', 'x-api-key', 'anthropic-version', 'host'],
                array_map(strtolower(...), array_keys($request->headers())),
            );

            $body = $request->data();
            $this->assertEqualsCanonicalizing(['model', 'max_tokens', 'system', 'messages', 'output_config'], array_keys($body));
            $this->assertSame(16000, $body['max_tokens']);
            $this->assertSame('medium', $body['output_config']['effort']);
            $this->assertSame('json_schema', $body['output_config']['format']['type']);
            $this->assertSame((new PhotoReadingAgent)->instructions(), $body['system']);
            $this->assertSame([['role' => 'user', 'content' => [
                ['type' => 'image', 'source' => ['type' => 'base64', 'media_type' => 'image/jpeg', 'data' => base64_encode(self::photo())]],
                ['type' => 'text', 'text' => 'この写真から、リストに入れる項目を書き出してください。'],
            ]]], $body['messages']);

            foreach ([$this->user->email, '送らない表示名', '送らないリスト名'] as $private) {
                $this->assertStringNotContainsString($private, json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            }

            return true;
        });
    }

    public function test_答えの形は、画面へ返す候補とそろえ、決めていない項目を足させない(): void
    {
        $this->fakeAnswer();

        $this->read()->assertOk();

        Http::assertSent(function (Request $request): bool {
            $schema = $request['output_config']['format']['schema'];
            $this->assertSame(['is_readable', 'has_unread', 'title', 'category', 'items', 'groups'], $schema['required']);
            $this->assertFalse($schema['additionalProperties']);
            // D-267：カテゴリーは、登録してある名前から選ばせる。決められないときは null
            $this->assertSame(
                [['type' => 'string', 'enum' => Category::orderBy('sort_order')->pluck('name')->all()], ['type' => 'null']],
                $schema['properties']['category']['anyOf'],
            );

            return true;
        });
    }

    /**
     * 200で届いても使えない答え。費用はかかっている。
     *
     * @param  array<string, mixed>  $message
     */
    #[DataProvider('unusableAnswers')]
    public function test_使えない答えは、費用を記録してから、読み取れなかったことにする(array $message, ?string $reason): void
    {
        $this->fakeMessage($message);

        $this->assertReadFailed();

        $this->assertRecorded(['status' => 'failed', 'input_tokens' => 3000, 'output_tokens' => 500, 'is_counted' => false, 'cost_yen' => 0.0908]);
        $this->assertLoggedReasons($reason === null ? [] : [['reason' => $reason, 'status' => null, 'type' => null]]);
    }

    /**
     * @return array<string, array{array<string, mixed>, string|null}>
     */
    public static function unusableAnswers(): array
    {
        $text = fn (string $text): array => ['content' => [['type' => 'text', 'text' => $text]]];
        $half = '{"is_readable":true,"has_unread":false,"title":"秘密の題名","category":null,"items":[{"name":"秘密の水筒"';

        return [
            '長すぎて途中で切れた' => [['stop_reason' => 'max_tokens', ...$text($half)], 'length'],
            '断られた' => [['stop_reason' => 'refusal', 'content' => []], 'content_filter'],
            '決めた形にならなかった' => [['stop_reason' => 'schema_enforcement_failed', ...$text($half)], 'unknown'],
            '途中までの形に見える答え' => [['stop_reason' => 'max_tokens', ...$text(json_encode(self::answer()))], 'length'],
            // ここから下は、最後まで答えたが、形が違う（PhotoReadingNormalizer が確かめる）
            '中身がない' => [['content' => []], null],
            '決めた形でない' => [$text('{"items":"秘密の水筒"}'), null],
        ];
    }

    /**
     * エラーの答えが届いた回は、費用がかからない（公式の料金の説明）。
     */
    #[DataProvider('errors')]
    public function test_エラーの答えが届いた回は、費用がかからなかったと記録する(int $status, string $type, string $message, string $reason): void
    {
        Http::fake(['*' => Http::response(['type' => 'error', 'error' => ['type' => $type, 'message' => $message]], $status)]);

        $this->assertReadFailed();

        Http::assertSentCount(1);
        $this->assertRecorded(['status' => 'failed', 'input_tokens' => null, 'output_tokens' => null, 'is_counted' => false, 'cost_yen' => 0]);
        $this->assertLoggedReasons([['reason' => $reason, 'status' => $status, 'type' => $type]]);
    }

    /**
     * @return array<string, array{int, string, string, string}>
     */
    public static function errors(): array
    {
        return [
            'キーが違う' => [401, 'authentication_error', 'invalid x-api-key', 'InvalidApiKeyException'],
            '会社の画面で決めた月の上限に達した' => [400, 'invalid_request_error', 'You have reached your specified API usage limits.', 'InsufficientCreditsException'],
            'クレジットがない' => [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', 'InsufficientCreditsException'],
            '送った形が違う' => [400, 'invalid_request_error', 'messages.0.content.0: 秘密の水筒', 'RequestException'],
            'モデルがない' => [404, 'not_found_error', 'model: claude-haiku-5-5', 'RequestException'],
            '回数が多すぎる' => [429, 'rate_limit_error', 'This request would exceed your rate limit.', 'RateLimitedException'],
            'AI側の不具合' => [500, 'api_error', 'Internal server error', 'RequestException'],
            '混んでいる' => [529, 'overloaded_error', 'Overloaded', 'ProviderOverloadedException'],
        ];
    }

    public function test_つながらない・時間切れの回は、費用が分からないので、見込みの額で数える(): void
    {
        Http::fakeSequence()
            ->pushFailedConnection('cURL error 28: Operation timed out')
            // 途中の中継が返した画面。AIの会社からのエラーの答えではない
            ->push('<html>Bad gateway</html>', 502);

        foreach ([null, 502] as $status) {
            AiRequest::query()->delete();

            $this->assertReadFailed();

            $this->assertRecorded(['status' => 'failed', 'is_counted' => false, 'cost_yen' => null, 'estimated_cost_yen' => 0.363]);
            $this->assertSame(['status' => $status, 'type' => null], Arr::only(array_pop($this->logged)->context, ['status', 'type']));
        }
    }

    public function test_使用量が届かなければ、費用を0円と記録しない(): void
    {
        $this->fakeMessage(['usage' => null]);

        $this->read()->assertOk();

        $this->assertRecorded(['status' => 'succeeded', 'is_counted' => true, 'cost_yen' => null, 'input_tokens' => null]);
    }

    public function test_見込みの額は、モデルごとに、測った中でいちばん多い量より高くする(): void
    {
        $this->fakeAnswer();

        $this->read()->assertOk();
        // (7,000 × 0.1ドル ＋ 3,000 × 0.5ドル) ÷ 100万 × 165円
        $this->assertRecorded(['estimated_cost_yen' => 0.363]);

        AiRequest::query()->delete();
        $this->read(isDetailed: true)->assertOk();
        // (7,000 × 2ドル ＋ 3,000 × 10ドル) ÷ 100万 × 165円
        $this->assertRecorded(['model' => 'claude-sonnet-5-6', 'estimated_cost_yen' => 7.26]);
    }

    public function test_写真・答え・キーを、ログに残さない(): void
    {
        Http::fakeSequence()
            ->push(['type' => 'error', 'error' => ['type' => 'invalid_request_error', 'message' => '秘密の水筒']], 400)
            ->pushFailedConnection('秘密の水筒')
            ->push(self::message(['stop_reason' => 'max_tokens'], ['title' => '秘密の水筒']));

        $this->assertReadFailed();
        $this->assertReadFailed();
        $this->assertReadFailed();

        $this->assertCount(3, $this->logged);
        foreach ($this->logged as $event) {
            $text = $event->message.json_encode($event->context, JSON_UNESCAPED_UNICODE);
            $this->assertStringNotContainsString('秘密の水筒', $text);
            $this->assertStringNotContainsString(self::KEY, $text);
            $this->assertStringNotContainsString(substr(base64_encode(self::photo()), 0, 20), $text);
        }
    }

    public function test_混んでいると答えたら、示された秒数を待って、1回だけ送り直す(): void
    {
        Http::fakeSequence()
            ->push(['type' => 'error', 'error' => ['type' => 'overloaded_error', 'message' => 'Overloaded']], 529, ['Retry-After' => '0'])
            ->push(self::message());

        $this->read()->assertOk();

        Http::assertSentCount(2);
        $this->assertRecorded(['status' => 'succeeded', 'cost_yen' => 0.0908]);
    }

    public function test_答えを待つ間に打ち切られないよう、処理の時間の制限を延ばす(): void
    {
        $this->fakeAnswer();
        $before = ini_get('max_execution_time');

        try {
            // 公開先の PHP の設定
            set_time_limit(30);
            $this->read()->assertOk();
            $this->assertSame('60', ini_get('max_execution_time'));

            // 制限のない所では、制限を付けない
            set_time_limit(0);
            $this->read()->assertOk();
            $this->assertSame('0', ini_get('max_execution_time'));
        } finally {
            set_time_limit((int) $before);
        }
    }

    public function test_設定した種類の部品を使う(): void
    {
        $this->assertInstanceOf(AnthropicPhotoReader::class, $this->app->make(PhotoReader::class));
    }

    private function read(bool $isDetailed = false): TestResponse
    {
        return $this->postJson('/api/ai/list-photos', [
            'photo' => 'data:image/jpeg;base64,'.base64_encode(self::photo()),
            ...($isDetailed ? ['is_detailed' => true] : []),
        ]);
    }

    private function assertReadFailed(): void
    {
        $this->read()->assertStatus(422)->assertExactJson(['code' => 'ai_read_failed', 'message' => self::FAILED]);
    }

    private static function photo(): string
    {
        return file_get_contents(__DIR__.'/../../Fixtures/avatars/square-256.jpg');
    }

    /**
     * 読み取れた答え（PhotoReadingAgent が決めた形）。
     *
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    private static function answer(array $changes = []): array
    {
        return [
            'is_readable' => true,
            'has_unread' => false,
            'title' => null,
            'category' => null,
            'items' => [['name' => '水筒', 'memo' => null]],
            'groups' => [],
            ...$changes,
        ];
    }

    /**
     * Claude の API の答え。
     *
     * @param  array<string, mixed>  $changes
     * @param  array<string, mixed>  $answer
     * @return array<string, mixed>
     */
    private static function message(array $changes = [], array $answer = []): array
    {
        return [
            'id' => 'msg_test',
            'type' => 'message',
            'role' => 'assistant',
            'model' => 'claude-haiku-5-5',
            // 考えた分は、中身のない thinking として先に届く
            'content' => [
                ['type' => 'thinking', 'thinking' => '', 'signature' => 'test'],
                ['type' => 'text', 'text' => json_encode(self::answer($answer), JSON_UNESCAPED_UNICODE)],
            ],
            'stop_reason' => 'end_turn',
            'usage' => ['input_tokens' => 3000, 'output_tokens' => 500],
            ...$changes,
        ];
    }

    /**
     * @param  array<string, mixed>  $answer
     */
    private function fakeAnswer(array $answer = []): void
    {
        Http::fake(['*' => Http::response(self::message(answer: $answer))]);
    }

    /**
     * @param  array<string, mixed>  $changes
     */
    private function fakeMessage(array $changes): void
    {
        Http::fake(['*' => Http::response(self::message($changes))]);
    }

    /**
     * @param  array<string, mixed>  $expected
     */
    private function assertRecorded(array $expected): void
    {
        $this->assertDatabaseCount('ai_requests', 1);
        $this->assertDatabaseHas('ai_requests', ['user_id' => $this->user->id, 'provider' => 'anthropic', ...$expected]);
    }

    /**
     * ログに残すのは、失敗の種類だけ（D-310）。
     *
     * @param  list<array{reason: string, status: int|null, type: string|null}>  $expected
     */
    private function assertLoggedReasons(array $expected): void
    {
        $this->assertSame($expected, array_map(fn (MessageLogged $event) => $event->context, $this->logged));
    }
}
