<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Database\Seeders\CategorySeeder;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Tests\TestCase;

/**
 * D-282：やめた「自分だけ」のグループ（D-236）の列と表を消す migration。
 * 表の形を変えるので、テストごとに migration を流し直す（RefreshDatabase では元に戻せない）。
 */
class PrivateGroupColumnsDropTest extends TestCase
{
    use DatabaseMigrations;

    public function test_「自分だけ」のグループが残っていたら何も消さずに止め、なければ列と表だけを消す(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $guard = require database_path('migrations/2026_12_27_144817_ensure_no_private_groups_remain.php');
        $migration = require database_path('migrations/2026_12_27_165908_drop_private_columns_from_packing_list_groups.php');
        $migration->down();
        $this->seed(CategorySeeder::class);

        $user = User::factory()->create();
        $list = PackingList::factory()->for($user)->create(['grouping_revision' => 4]);
        $group = PackingListGroup::factory()->for($list)->create(['name' => 'パパ用', 'sort_order' => 0]);
        $item = PackingListItem::factory()->for($list)->create(['name' => 'ビール', 'group_id' => $group->id, 'sort_order' => 1]);
        DB::table('packing_list_private_revisions')->insert(['packing_list_id' => $list->id, 'user_id' => $user->id, 'revision' => 7]);
        DB::table('packing_list_groups')->where('id', $group->id)->update(['private_user_id' => $user->id]);

        // 段階2の確認用の migration も、列と表を消す migration も止まる。件数だけを知らせ、名前は出さない
        foreach ([$guard, $migration] as $stopped) {
            try {
                $stopped->up();
                $this->fail('「自分だけ」のグループが残っているのに、止まらなかった');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('1件残って', $e->getMessage());
                $this->assertStringNotContainsString('パパ用', $e->getMessage());
                $this->assertStringNotContainsString('ビール', $e->getMessage());
            }
        }
        $this->assertSame($user->id, DB::table('packing_list_groups')->where('id', $group->id)->value('private_user_id'));
        $this->assertSame(7, DB::table('packing_list_private_revisions')->value('revision'));

        // 残っていなければ通る。本人だけの版の数字は中身ではないので、残っていても一緒に消す
        DB::table('packing_list_groups')->update(['private_user_id' => null]);
        $guard->up();
        $migration->up();

        $this->assertFalse(Schema::hasColumn('packing_list_groups', 'private_user_id'));
        $this->assertFalse(Schema::hasTable('packing_list_private_revisions'));
        $this->assertSame(['パパ用', 0], [$group->fresh()->name, $group->fresh()->sort_order]);
        $this->assertSame(['ビール', $group->id], [$item->fresh()->name, $item->fresh()->group_id]);
        $this->assertSame(4, $list->fresh()->grouping_revision);
    }
}
