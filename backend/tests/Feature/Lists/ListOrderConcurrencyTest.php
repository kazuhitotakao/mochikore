<?php

namespace Tests\Feature\Lists;

use App\Enums\ListSort;
use App\Models\PackingList;
use App\Models\PackingListSortOrder;
use App\Models\User;
use App\Services\ListOrderService;
use Database\Seeders\CategorySeeder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\Concurrency;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * 自分で並べた順（D-170、API-77・78）を同時に保存しても、どちらか一方の順番だけが残り、混ざらない。
 */
class ListOrderConcurrencyTest extends TestCase
{
    // 別プロセスから同じデータを読むため、未コミットのテスト用トランザクションを使わない
    use DatabaseMigrations;

    public function test_2つの並べ替えを同時に保存しても、どちらかの順番がそのまま残る(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $this->seed(CategorySeeder::class);
        $user = User::factory()->create(['list_sort' => ListSort::Custom]);
        $ids = PackingList::factory()->for($user)->count(4)->create()->pluck('id')->all();
        $userId = $user->id;
        $first = $ids;
        $second = array_reverse($ids);

        $this->runTogether([
            static function () use ($userId, $first) {
                app(ListOrderService::class)->reorder(User::findOrFail($userId), $first);

                return 'first';
            },
            static function () use ($userId, $second) {
                app(ListOrderService::class)->reorder(User::findOrFail($userId), $second);

                return 'second';
            },
        ]);

        $saved = PackingListSortOrder::where('user_id', $userId)->orderBy('sort_order')->pluck('packing_list_id')->all();
        $this->assertContains($saved, [$first, $second]);
    }

    public function test_自分で並べた順への切り替えと並べ替えを同時に行っても、位置は1件ずつ(): void
    {
        $this->seed(CategorySeeder::class);
        $user = User::factory()->create();
        $ids = PackingList::factory()->for($user)->count(4)->create()->pluck('id')->all();
        $userId = $user->id;
        $order = array_reverse($ids);

        $this->runTogether([
            static function () use ($userId) {
                app(ListOrderService::class)->changeSort(User::findOrFail($userId), ListSort::Custom);

                return 'custom';
            },
            static function () use ($userId, $order) {
                app(ListOrderService::class)->reorder(User::findOrFail($userId), $order);

                return 'reordered';
            },
        ]);

        $positions = PackingListSortOrder::where('user_id', $userId)->orderBy('sort_order')->pluck('sort_order', 'packing_list_id');
        $this->assertSame([0, 1, 2, 3], $positions->values()->all());
        $this->assertEqualsCanonicalizing($ids, $positions->keys()->all());
        $this->assertSame(ListSort::Custom, $user->fresh()->list_sort);
    }

    /**
     * 2つの処理を別プロセスで同時に始める。リストを読む問い合わせの後で待ち、処理が重なるようにする。
     *
     * @param  list<\Closure(): string>  $actions
     */
    private function runTogether(array $actions): void
    {
        $barrier = sys_get_temp_dir().'/mochikore-list-order-'.bin2hex(random_bytes(8));
        mkdir($barrier, 0700);
        $tasks = [];

        foreach ($actions as $index => $action) {
            $tasks[] = static function () use ($action, $barrier, $index) {
                // 子プロセスにもテスト用DBを明示し、開発用DBへは書き込まない
                config(['database.connections.mysql.database' => 'mochikore_test']);
                DB::purge('mysql');
                if (DB::getDatabaseName() !== 'mochikore_test') {
                    throw new \RuntimeException('The list order test requires mochikore_test.');
                }

                file_put_contents($barrier.'/'.$index, 'ready');
                $deadline = microtime(true) + 5;
                while (count(glob($barrier.'/*')) < 2) {
                    if (microtime(true) > $deadline) {
                        throw new \RuntimeException('The concurrent list order test did not start.');
                    }
                    usleep(1000);
                }

                DB::listen(static function (QueryExecuted $query) {
                    if (str_starts_with($query->sql, 'select') && str_contains($query->sql, 'packing_lists')) {
                        usleep(300000);
                    }
                });

                return $action();
            };
        }

        try {
            Concurrency::driver('process')->run($tasks, 20);
        } finally {
            foreach (glob($barrier.'/*') as $file) {
                unlink($file);
            }
            rmdir($barrier);
        }
    }
}
