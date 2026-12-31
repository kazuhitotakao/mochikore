<?php

namespace Tests\Feature\Lists;

use App\Models\AiRequest;
use App\Models\Category;
use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\User;
use App\Services\PhotoReadingRegistrationService;
use Database\Seeders\CategorySeeder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Concurrency;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * API-100・D-308：「リストを作成」の連打などで、同じ読み取りが同時に2回届いたとき。
 */
class CreateListWithItemsConcurrencyTest extends TestCase
{
    // 別プロセスから同じデータを読むため、未コミットのテスト用トランザクションを使わない
    use DatabaseMigrations;

    public function test_同じ読み取りが同時に2回届いても、リストを1つだけ作り、どちらも同じリストを返す(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $this->seed(CategorySeeder::class);
        $reading = AiRequest::factory()->create();
        $readingId = $reading->id;
        $userId = $reading->user_id;
        $categoryId = Category::value('id');
        $barrier = sys_get_temp_dir().'/mochikore-photo-list-'.bin2hex(random_bytes(8));
        mkdir($barrier, 0700);
        $tasks = [];

        for ($index = 0; $index < 2; $index++) {
            $tasks[] = static function () use ($readingId, $userId, $categoryId, $barrier, $index) {
                // 子プロセスにもテスト用DBを明示し、開発用DBへは書き込まない。回数の記録はプロセスの中だけに置く
                config(['database.connections.mysql.database' => 'mochikore_test', 'cache.default' => 'array']);
                DB::purge('mysql');
                if (DB::getDatabaseName() !== 'mochikore_test') {
                    throw new \RuntimeException('The photo list test requires mochikore_test.');
                }

                file_put_contents($barrier.'/'.$index, 'ready');
                $deadline = microtime(true) + 5;
                while (count(glob($barrier.'/*')) < 2) {
                    if (microtime(true) > $deadline) {
                        throw new \RuntimeException('The concurrent photo list test did not start.');
                    }
                    usleep(1000);
                }

                // 登録済みかを読んでから書くまでの間を広げ、どちらも「まだ登録していない」と見た状態で重ねる
                DB::listen(static function (QueryExecuted $query) {
                    if (str_starts_with($query->sql, 'select') && str_contains($query->sql, 'ai_requests')) {
                        usleep(500000);
                    }
                });

                $list = app(PhotoReadingRegistrationService::class)->createList(
                    User::findOrFail($userId),
                    $readingId,
                    ['title' => '遠足の持ち物', 'category_id' => $categoryId],
                    [['name' => '水筒', 'memo' => '500ml']],
                    [['name' => '着るもの', 'items' => [['name' => '帽子']]]],
                );

                return [
                    'id' => $list->id,
                    'created' => $list->wasRecentlyCreated,
                    'additions' => (int) RateLimiter::attempts('item-additions:'.$userId),
                ];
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

        $list = PackingList::sole();
        usort($results, fn (array $a, array $b) => $b['created'] <=> $a['created']);
        $this->assertSame([
            ['id' => $list->id, 'created' => true, 'additions' => 2],
            // D-97：何も足していないほうは、数えた分を戻す
            ['id' => $list->id, 'created' => false, 'additions' => 0],
        ], $results);
        $this->assertSame(1, $list->groups()->count());
        $this->assertSame(2, PackingListItem::count());
        $this->assertSame($list->id, $reading->fresh()->packing_list_id);
    }
}
