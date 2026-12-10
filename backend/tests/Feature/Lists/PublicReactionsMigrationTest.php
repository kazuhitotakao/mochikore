<?php

namespace Tests\Feature\Lists;

use App\Models\PackingList;
use App\Models\User;
use Database\Seeders\CategorySeeder;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * D-203：今あるコピー（D-117・D-196 の数え方）を、コピーした人の記録に引き継ぐ。
 */
class PublicReactionsMigrationTest extends TestCase
{
    use DatabaseMigrations;

    public function test_今あるコピーをコピーした人ごとに1行で引き継ぎ、本人のコピーは入れない(): void
    {
        $this->assertSame('mochikore_test', DB::getDatabaseName());
        $migration = require database_path('migrations/2026_12_10_115845_create_public_list_reactions_tables.php');
        $migration->down();
        $this->seed(CategorySeeder::class);

        [$owner, $a, $b] = User::factory()->count(3)->create()->all();
        $source = PackingList::factory()->for($owner)->create();
        $public = $this->publish($source)->publicList()->value('id');
        $orphan = PackingList::factory()->for($owner)->create();
        $orphanPublic = $this->publish($orphan)->publicList()->value('id');
        // 退会して残した公開内容（user_id が NULL）は、だれのコピーも数える
        DB::table('public_lists')->where('id', $orphanPublic)->update(['user_id' => null, 'packing_list_id' => null]);
        $firstCopiedAt = now()->subDays(3)->startOfSecond();
        PackingList::factory()->for($a)->create(['source_public_list_id' => $public, 'created_at' => $firstCopiedAt]);
        PackingList::factory()->for($a)->create(['source_public_list_id' => $public, 'created_at' => now()->subDay()]);
        PackingList::factory()->for($b)->create(['source_public_list_id' => $public]);
        PackingList::factory()->for($owner)->create(['source_public_list_id' => $public]);
        PackingList::factory()->for($owner)->create(['source_public_list_id' => $orphanPublic]);
        // 限定公開のリンクからのコピー（公開内容の番号がない）は入れない
        PackingList::factory()->for($b)->create(['source_list_id' => $orphan->id]);

        $migration->up();

        $rows = DB::table('public_list_copies')->orderBy('public_list_id')->orderBy('user_id')->get();
        $this->assertSame(
            [[$public, $a->id], [$public, $b->id], [$orphanPublic, $owner->id]],
            $rows->map(fn ($row) => [$row->public_list_id, $row->user_id])->all(),
        );
        $this->assertSame($firstCopiedAt->toDateTimeString(), $rows->first()->created_at);
        $this->assertSame(0, DB::table('public_list_likes')->count());

        // 終わった後の巻き戻しで、D-196 の移行は元のリストのない公開内容を戻せないため、先に消しておく
        DB::table('public_lists')->where('id', $orphanPublic)->delete();
    }
}
