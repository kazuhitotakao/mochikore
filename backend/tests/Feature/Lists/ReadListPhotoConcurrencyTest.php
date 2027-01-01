<?php

namespace Tests\Feature\Lists;

use App\Enums\AiRequestStatus;
use App\Enums\PhotoReadingMode;
use App\Exceptions\ApiException;
use App\Models\AiRequest;
use App\Models\User;
use App\Services\FakePhotoReader;
use App\Services\PhotoReader;
use App\Services\PhotoReadingService;
use Closure;
use Database\Seeders\CategorySeeder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Concurrency;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use SensitiveParameter;
use Tests\TestCase;

/**
 * API-99・D-309：「読み取る」の連打や、2つの端末・2人からの操作で、読み取りが同時に2回届いたとき。
 */
class ReadListPhotoConcurrencyTest extends TestCase
{
    // 別プロセスから同じデータを読むため、未コミットのテスト用トランザクションを使わない
    use DatabaseMigrations;

    public function test_同じ人の読み取りが同時に2回届いても、1件だけ読み取り、もう1件は断る(): void
    {
        $userId = User::factory()->create()->id;

        // 断られる側が確かめ終わるまで、読み取りを終わらせない
        $results = $this->readAtOnce([$userId, $userId], isCounted: false, readingMicroseconds: 1_500_000);

        $this->assertSame(['no_items', 'too_many_requests'], $results);
        $this->assertSame(AiRequestStatus::Succeeded, AiRequest::sole()->status);
    }

    #[DataProvider('spentThisMonth')]
    public function test_別の人の読み取りが同時に届いても、合わせて月の額を超えない(?float $spent): void
    {
        $userIds = User::factory()->count(2)->create()->modelKeys();
        if ($spent !== null) {
            AiRequest::factory()->create(['user_id' => null, 'cost_yen' => $spent]);
        }

        // 1回の見込みは60円。1人分は月の100円に収まり、2人分では超える
        $results = $this->readAtOnce($userIds, isCounted: true, readingMicroseconds: 0);

        $this->assertSame(['ai_unavailable', 'no_items'], $results);
        $this->assertSame(1, AiRequest::where('is_counted', true)->count());
    }

    /**
     * @return array<string, array{float|null}>
     */
    public static function spentThisMonth(): array
    {
        return [
            // 今月の行がまだないと、ロックする行もない
            '月の初めての読み取り' => [null],
            '今月の記録がある' => [10.0],
        ];
    }

    /**
     * 別プロセスから同時に読み取り、結果かエラーの code を、名前の順に並べて返す。
     *
     * @param  list<int>  $userIds
     * @return list<string>
     */
    private function readAtOnce(array $userIds, bool $isCounted, int $readingMicroseconds): array
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $this->seed(CategorySeeder::class);
        $barrier = sys_get_temp_dir().'/mochikore-read-photo-'.bin2hex(random_bytes(8));
        mkdir($barrier, 0700);
        $tasks = array_map(
            fn (int $userId, int $index): Closure => self::readingTask($userId, $userIds, $barrier, $index, $isCounted, $readingMicroseconds),
            $userIds,
            array_keys($userIds),
        );

        try {
            $results = Concurrency::driver('process')->run($tasks, 15);
        } finally {
            foreach (glob($barrier.'/*') as $file) {
                unlink($file);
            }
            rmdir($barrier);
        }

        sort($results);

        return $results;
    }

    /**
     * @param  list<int>  $allowedUserIds
     */
    private static function readingTask(int $userId, array $allowedUserIds, string $barrier, int $index, bool $isCounted, int $readingMicroseconds): Closure
    {
        return static function () use ($userId, $allowedUserIds, $barrier, $index, $isCounted, $readingMicroseconds) {
            // 子プロセスにもテスト用DBを明示し、開発用DBへは書き込まない
            config([
                'database.connections.mysql.database' => 'mochikore_test',
                'photo_reading.reader' => 'fake',
                'photo_reading.fake_scene' => null,
                'photo_reading.allowed_user_ids' => $allowedUserIds,
                'photo_reading.daily_limit_per_user' => 20,
                'photo_reading.monthly_limit_yen' => 100,
            ]);
            DB::purge('mysql');
            if (DB::getDatabaseName() !== 'mochikore_test') {
                throw new \RuntimeException('The photo reading test requires mochikore_test.');
            }
            app()->instance(PhotoReader::class, new class($isCounted, $readingMicroseconds) extends FakePhotoReader
            {
                public function __construct(private bool $isCounted, private int $readingMicroseconds) {}

                public function isCounted(): bool
                {
                    return $this->isCounted;
                }

                public function estimatedCostYen(PhotoReadingMode $mode): float
                {
                    return $this->isCounted ? 60 : 0;
                }

                public function read(#[SensitiveParameter] string $jpeg, PhotoReadingMode $mode, Closure $recordUsage): array
                {
                    usleep($this->readingMicroseconds);

                    return ['is_readable' => true, 'has_unread' => false, 'title' => null, 'category' => null, 'items' => [], 'groups' => []];
                }
            });

            file_put_contents($barrier.'/'.$index, 'ready');
            $deadline = microtime(true) + 5;
            while (count(glob($barrier.'/*')) < 2) {
                if (microtime(true) > $deadline) {
                    throw new \RuntimeException('The concurrent photo reading test did not start.');
                }
                usleep(1000);
            }

            // 前の読み取り・今月の額を調べてから足すまでの間を広げ、どちらも調べ終わった状態で重ねる
            DB::listen(static function (QueryExecuted $query) {
                if (str_starts_with($query->sql, 'select') && str_contains($query->sql, 'ai_requests')) {
                    usleep(500000);
                }
            });

            try {
                return app(PhotoReadingService::class)->read(User::findOrFail($userId), 'jpeg')['result']->value;
            } catch (ApiException $e) {
                return $e->errorCode->value;
            }
        };
    }
}
