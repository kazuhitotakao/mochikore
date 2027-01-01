<?php

namespace Tests\Feature\Lists;

use App\Enums\AiRequestStatus;
use App\Exceptions\ApiException;
use App\Models\AiRequest;
use App\Models\User;
use App\Services\PhotoReader;
use App\Services\PhotoReadingService;
use Database\Seeders\CategorySeeder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Concurrency;
use Illuminate\Support\Facades\DB;
use SensitiveParameter;
use Tests\TestCase;

/**
 * API-99・D-309：「読み取る」の連打や、2つの端末からの操作で、同じ人の読み取りが同時に2回届いたとき。
 */
class ReadListPhotoConcurrencyTest extends TestCase
{
    // 別プロセスから同じデータを読むため、未コミットのテスト用トランザクションを使わない
    use DatabaseMigrations;

    public function test_同じ人の読み取りが同時に2回届いても、1件だけ読み取り、もう1件は断る(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $this->seed(CategorySeeder::class);
        $userId = User::factory()->create()->id;
        $barrier = sys_get_temp_dir().'/mochikore-read-photo-'.bin2hex(random_bytes(8));
        mkdir($barrier, 0700);
        $tasks = [];

        for ($index = 0; $index < 2; $index++) {
            $tasks[] = static function () use ($userId, $barrier, $index) {
                // 子プロセスにもテスト用DBを明示し、開発用DBへは書き込まない
                config(['database.connections.mysql.database' => 'mochikore_test', 'photo_reading.reader' => 'fake', 'photo_reading.fake_scene' => null]);
                DB::purge('mysql');
                if (DB::getDatabaseName() !== 'mochikore_test') {
                    throw new \RuntimeException('The photo reading test requires mochikore_test.');
                }
                // 断られる側が確かめ終わるまで、読み取りを終わらせない
                app()->instance(PhotoReader::class, new class implements PhotoReader
                {
                    public function read(#[SensitiveParameter] string $jpeg): array
                    {
                        usleep(1500000);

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

                // 前の読み取りを調べてから足すまでの間を広げ、どちらも「前の読み取りはない」と見た状態で重ねる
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

        try {
            $results = Concurrency::driver('process')->run($tasks, 15);
        } finally {
            foreach (glob($barrier.'/*') as $file) {
                unlink($file);
            }
            rmdir($barrier);
        }

        sort($results);
        $this->assertSame(['no_items', 'too_many_requests'], $results);
        $this->assertSame(AiRequestStatus::Succeeded, AiRequest::sole()->status);
    }
}
